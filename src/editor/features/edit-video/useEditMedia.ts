import { useEffect, useState } from 'react';
import type { MediaEngine } from 'stellar-core/ports/media';
import type { Timeline } from 'stellar-core/types/timeline';
import { waveformOf } from 'stellar-media-web';
import { useServices } from '../../app/servicesContext';

/** Stills decoded at once (as on the phone: 20 clips used to open 20 decoders). */
const STILLS_AT_ONCE = 3;

/** A still of one video at one moment. */
export type StillRequest = { uri: string; sec: number };

/** Stills are asked for to the half second, so nearby ones are shared. */
const stillKey = (r: StillRequest, width: number): string =>
  `${r.uri}|${Math.round(r.sec * 2) / 2}|${width}`;

type StillCache = {
  results: Map<string, Promise<string | null>>;
  running: number;
  waiting: (() => void)[];
};

/** Per media engine (tests make their own), for the whole visit. */
const caches = new WeakMap<MediaEngine, StillCache>();

function cacheFor(media: MediaEngine): StillCache {
  let cache = caches.get(media);
  if (!cache) {
    cache = { results: new Map(), running: 0, waiting: [] };
    caches.set(media, cache);
  }
  return cache;
}

/** One still (a JPEG data URL), or null when the video can't be read. */
function stillOf(
  media: MediaEngine,
  request: StillRequest,
  width: number,
): Promise<string | null> {
  const cache = cacheFor(media);
  const key = stillKey(request, width);
  let found = cache.results.get(key);
  if (!found) {
    found = (async () => {
      if (cache.running >= STILLS_AT_ONCE) {
        await new Promise<void>(resolve => cache.waiting.push(resolve));
      }
      cache.running += 1;
      try {
        const src = await media.getThumbnail(request.uri, request.sec, width);
        if (src === null) cache.results.delete(key); // retried after access comes back
        return src;
      } catch {
        cache.results.delete(key); // try again later (access may come back)
        return null;
      } finally {
        cache.running -= 1;
        cache.waiting.shift()?.();
      }
    })();
    cache.results.set(key, found);
  }
  return found;
}

/** Bumped when file access is granted, so unread stills are asked for again. */
let accessRound = 0;
const accessListeners = new Set<(round: number) => void>();

/** Ask again for every still that couldn't be read (after Allow access). */
export function retryStills(): void {
  accessRound += 1;
  accessListeners.forEach(l => l(accessRound));
}

export type Stills = {
  /** The still for a request (undefined: not yet; null: can't be read). */
  srcOf: (request: StillRequest) => string | null | undefined;
  /** Requests answered so far, of all of them ("making thumbnails 4 of 9"). */
  done: number;
  total: number;
};

/** Stills for [requests], [width] px wide, filled in as they're decoded. */
export function useStills(
  requests: readonly StillRequest[],
  width: number,
): Stills {
  const { media } = useServices();
  const [found, setFound] = useState<ReadonlyMap<string, string | null>>(
    () => new Map(),
  );
  const keys = requests.map(r => stillKey(r, width));
  const signature = keys.join('\n');
  const [round, setRound] = useState(accessRound);
  useEffect(() => {
    accessListeners.add(setRound);
    return () => {
      accessListeners.delete(setRound);
    };
  }, []);

  useEffect(() => {
    let live = true;
    for (const request of requests) {
      const key = stillKey(request, width);
      void stillOf(media, request, width).then(src => {
        if (!live) return;
        setFound(before => {
          if (before.get(key) === src) return before;
          const next = new Map(before);
          next.set(key, src);
          return next;
        });
      });
    }
    return () => {
      live = false;
    };
    // The requests are the same while their signature is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, media, width, round]);

  return {
    srcOf: request => found.get(stillKey(request, width)),
    done: new Set(keys.filter(k => found.has(k))).size,
    total: new Set(keys).size,
  };
}

/**
 * How loud the edit's music is along the edit (the music lane), or null
 * while it's being decoded (or when there is no music).
 */
export function useWaveform(
  music: Timeline['music'] | null,
  lengthSec: number,
): number[] | null {
  const { resolveMediaFile } = useServices();
  const [result, setResult] = useState<{
    key: string;
    peaks: number[];
  } | null>(null);
  const uri = music && !music.off ? music.uri : null;
  const from = music?.startSec ?? 0;
  // Whole seconds: a little past the end is fine, and trims don't re-decode.
  const to = from + Math.ceil(lengthSec);
  const key = `${uri}|${from}|${to}`;

  useEffect(() => {
    if (!uri || to <= from) return;
    let live = true;
    resolveMediaFile(uri)
      .then(file => waveformOf(file, from, to))
      .then(
        peaks => {
          if (live) setResult({ key, peaks });
        },
        () => {
          if (live) setResult({ key, peaks: [] });
        },
      );
    return () => {
      live = false;
    };
  }, [key, uri, from, to, resolveMediaFile]);

  return uri && result?.key === key ? result.peaks : null;
}

/** The picked files' names by uri (the bin lists them). */
export function useFileNames(
  uris: readonly string[],
): ReadonlyMap<string, string> {
  const { mediaLibrary } = useServices();
  const [names, setNames] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const signature = uris.join('\n');
  useEffect(() => {
    let live = true;
    void Promise.all(
      uris.map(async uri => [uri, await mediaLibrary.nameOf(uri)] as const),
    ).then(pairs => {
      if (!live) return;
      setNames(
        new Map(
          pairs.filter((p): p is readonly [string, string] => p[1] !== null),
        ),
      );
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, mediaLibrary]);
  return names;
}

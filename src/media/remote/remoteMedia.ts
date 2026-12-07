import { BlobSource, CustomSource, type Source } from 'mediabunny';
import { MediaError } from '../errors';

/** Reads byte ranges of a file somewhere else (the host's storage). */
export interface RangeReader {
  /** The whole file's size in bytes. */
  readonly size: number;
  /** Bytes [start, end): end is exclusive. */
  read(start: number, end: number): Promise<Uint8Array>;
  /** Stops pending reads for good. */
  close?(): void;
}

/**
 * A video read in ranges, never whole: the host's URL on the page, or a
 * port to the page in a worker. Same facts as a File (size, name, date),
 * so the rest of the media layer treats both alike.
 */
export class RemoteMedia {
  readonly kind = 'remote';
  constructor(
    readonly reader: RangeReader,
    readonly name: string,
    readonly lastModified: number,
    /**
     * The URL a <video> element can play directly (no headers or
     * credentials needed), or null.
     */
    readonly playableUrl: string | null = null,
  ) {}

  get size(): number {
    return this.reader.size;
  }
}

/** Remote reads are fetched in blocks this big, so neighbouring reads share them. */
const BLOCK_BYTES = 512 * 1024;
/** Blocks kept per remote video (most recently used first to stay). */
const SHARED_CACHE_BYTES = 32 * 1024 * 1024;

/**
 * One cache in front of a remote video for every reader of it: the probe,
 * the analysis and player workers, stills and sound all read the same
 * parts, and each would otherwise fetch them again. Reads are rounded out
 * to whole blocks; missing neighbouring blocks are fetched in one request,
 * and a block already on its way is waited for, not asked for twice.
 */
export function withBlockCache(
  reader: RangeReader,
  options: { blockBytes?: number; maxBytes?: number } = {},
): RangeReader {
  const block = options.blockBytes ?? BLOCK_BYTES;
  const maxBlocks = Math.max(
    1,
    Math.floor((options.maxBytes ?? SHARED_CACHE_BYTES) / block),
  );
  // Map order is use order: the first entry is the least recently used.
  const blocks = new Map<number, Promise<Uint8Array>>();
  const touch = (index: number, value: Promise<Uint8Array>): void => {
    blocks.delete(index);
    blocks.set(index, value);
    while (blocks.size > maxBlocks) {
      const oldest = blocks.keys().next().value;
      if (oldest === undefined) break;
      blocks.delete(oldest);
    }
  };

  /** Fetches blocks [first, last] in one read; each gets its own promise. */
  const fetchRun = (first: number, last: number): void => {
    const start = first * block;
    const end = Math.min(reader.size, (last + 1) * block);
    const all = reader.read(start, end);
    for (let i = first; i <= last; i++) {
      const from = i * block - start;
      const part = all.then(bytes =>
        bytes.subarray(from, Math.min(bytes.length, from + block)),
      );
      // A failed block is forgotten, so the next read tries again.
      part.catch(() => {
        if (blocks.get(i) === part) blocks.delete(i);
      });
      touch(i, part);
    }
  };

  return {
    size: reader.size,
    async read(start, end) {
      const from = Math.max(0, start);
      const to = Math.min(reader.size, end);
      if (to <= from) return new Uint8Array(0);
      const first = Math.floor(from / block);
      const last = Math.floor((to - 1) / block);
      let run: number | null = null;
      for (let i = first; i <= last; i++) {
        const known = blocks.get(i);
        if (known) {
          touch(i, known);
          if (run !== null) fetchRun(run, i - 1);
          run = null;
        } else if (run === null) run = i;
      }
      if (run !== null) fetchRun(run, last);
      const parts: Uint8Array[] = [];
      for (let i = first; i <= last; i++) {
        const part = blocks.get(i);
        // Evicted while this read was being set up: read it on its own.
        parts.push(
          await (part ??
            reader.read(i * block, Math.min(reader.size, (i + 1) * block))),
        );
      }
      const out = new Uint8Array(to - from);
      let at = 0;
      for (let i = first; i <= last; i++) {
        const bytes = parts[i - first];
        const blockStart = i * block;
        const sliceFrom = Math.max(from, blockStart) - blockStart;
        const sliceTo = Math.min(to, blockStart + bytes.length) - blockStart;
        out.set(bytes.subarray(sliceFrom, sliceTo), at);
        at += sliceTo - sliceFrom;
      }
      return out;
    },
    close() {
      blocks.clear();
      reader.close?.();
    },
  };
}

/** A file to read: a File (name, date), a plain Blob, or a remote video. */
export type MediaBlob =
  | (Blob & { name?: string; lastModified?: number })
  | RemoteMedia;

export function isRemote(media: MediaBlob): media is RemoteMedia {
  return media instanceof RemoteMedia;
}

/** Mediabunny keeps this much of a remote file in memory while reading it. */
const REMOTE_CACHE_BYTES = 16 * 1024 * 1024;

/** The Mediabunny source for a file, local or remote. */
export function sourceOf(media: MediaBlob): Source {
  if (!isRemote(media)) return new BlobSource(media);
  return new CustomSource({
    getSize: () => media.size,
    read: (start, end) => media.reader.read(start, end),
    maxCacheSize: REMOTE_CACHE_BYTES,
    prefetchProfile: 'network',
  });
}

// ── Across to workers ─────────────────────────────────────────────────
// A remote video's reader can't be sent to a worker (it holds the host's
// headers function), so the worker gets a MessagePort and asks the page
// for each range.

/** A remote video as a worker receives it. */
export type RemoteHandle = {
  kind: 'remote';
  size: number;
  name: string;
  lastModified: number;
  port: MessagePort;
};

/** A file as it crosses to a worker. */
export type WorkerMedia = Blob | RemoteHandle;

type RangeAsk = { id: number; start: number; end: number };
type RangeAnswer =
  | { id: number; bytes: Uint8Array }
  | { id: number; code: string; message: string };

/** A file ready to post to a worker. */
export type ToWorker = {
  value: WorkerMedia;
  /** Post these with the message. */
  transfer: Transferable[];
  /** The worker is done with the file: stop answering its reads. */
  release: () => void;
};

/** What to post to a worker for [media], and what to transfer with it. */
export function toWorker(media: MediaBlob): ToWorker {
  if (!isRemote(media)) {
    return { value: media, transfer: [], release: () => undefined };
  }
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }: MessageEvent<RangeAsk>) => {
    media.reader.read(data.start, data.end).then(
      bytes => {
        // A copy the port can transfer (the reader's may be shared).
        const own = bytes.slice();
        port1.postMessage({ id: data.id, bytes: own } satisfies RangeAnswer, [
          own.buffer,
        ]);
      },
      (error: unknown) =>
        port1.postMessage({
          id: data.id,
          code: error instanceof MediaError ? error.code : 'E_URI_ACCESS',
          message: error instanceof Error ? error.message : String(error),
        } satisfies RangeAnswer),
    );
  };
  return {
    value: {
      kind: 'remote',
      size: media.size,
      name: media.name,
      lastModified: media.lastModified,
      port: port2,
    },
    transfer: [port2],
    release: () => {
      port1.onmessage = null;
      port1.close();
    },
  };
}

function isHandle(value: WorkerMedia): value is RemoteHandle {
  return !(value instanceof Blob) && value.kind === 'remote';
}

/** In a worker: the file it was sent, with remote reads going back to the page. */
export function fromWorker(value: WorkerMedia): MediaBlob {
  if (!isHandle(value)) return value;
  const { port } = value;
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void }
  >();
  port.onmessage = ({ data }: MessageEvent<RangeAnswer>) => {
    const ask = pending.get(data.id);
    if (!ask) return;
    pending.delete(data.id);
    if ('bytes' in data) ask.resolve(data.bytes);
    else {
      ask.reject(
        new MediaError(
          data.code === 'E_CANCELLED' ? 'E_CANCELLED' : 'E_URI_ACCESS',
          data.message,
        ),
      );
    }
  };
  const reader: RangeReader = {
    size: value.size,
    read: (start, end) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        port.postMessage({ id, start, end } satisfies RangeAsk);
      }),
    close: () => {
      for (const ask of pending.values()) {
        ask.reject(new MediaError('E_CANCELLED', 'Reading stopped.'));
      }
      pending.clear();
      port.close();
    },
  };
  return new RemoteMedia(reader, value.name, value.lastModified);
}

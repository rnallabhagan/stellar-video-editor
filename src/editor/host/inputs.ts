import { RemoteMedia, withBlockCache, type MediaBlob } from 'stellar-media-web';
import { EditorError } from '../../errors';
import {
  HttpFailure,
  openHttpVideo,
  type HttpOpened,
  type HttpVideo,
} from './httpRange';
import type {
  InputLimits,
  LoaderInput,
  BeatHints,
  UrlInput,
} from '../../types';

/** The most a host may ask for; a host may lower these but never raise them. */
export const DEFAULT_LIMITS: Required<InputLimits> = {
  maxFiles: 20,
  maxFileSizeBytes: 4 * 1024 ** 3,
  maxDurationSec: 3600,
  maxAudioDurationSec: 600,
  maxAudioSizeBytes: 100 * 1024 ** 2,
};

/**
 * Host limits merged with the defaults; a host may lower but never raise them
 * (values above default are clamped; non-positive / non-finite values throw
 * EditorError E_INVALID_INPUT).
 */
export function resolveLimits(limits?: InputLimits): Required<InputLimits> {
  const pick = (key: keyof InputLimits): number => {
    const value: unknown = limits?.[key];
    if (value === undefined) return DEFAULT_LIMITS[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new EditorError(
        'E_INVALID_INPUT',
        `Limit ${key} must be a positive number.`,
      );
    }
    return Math.min(value, DEFAULT_LIMITS[key]);
  };
  const maxFiles = Math.floor(pick('maxFiles'));
  if (maxFiles < 1) {
    throw new EditorError(
      'E_INVALID_INPUT',
      'Limit maxFiles must be 1 or more.',
    );
  }
  return {
    maxFiles,
    maxFileSizeBytes: pick('maxFileSizeBytes'),
    maxDurationSec: pick('maxDurationSec'),
    maxAudioDurationSec: pick('maxAudioDurationSec'),
    maxAudioSizeBytes: pick('maxAudioSizeBytes'),
  };
}

/** One validated input, normalised. `hostId`: the id the host gave it, if any. */
export type HostInput = HostInputKind & { hostId?: string };

type HostInputKind =
  | { kind: 'blob'; id: string; index: number; name: string; file: Blob }
  | {
      kind: 'url';
      id: string;
      index: number;
      name: string;
      url: string;
      headers?: UrlInput['headers'];
      credentials: RequestCredentials;
      sizeBytes?: number;
    }
  | {
      kind: 'loader';
      id: string;
      index: number;
      name: string;
      load: LoaderInput['load'];
    };

/** What an input is, in messages. */
export type InputNoun = 'Video' | 'Song';

/** Labels an input by position only, so messages never leak URLs or names taken from them. */
const labelFor =
  (noun: InputNoun) =>
  (index: number): string =>
    `${noun} ${index + 1}`;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/** `https:` and `blob:` only; plain `http:` just for local testing. */
function isAllowedUrl(url: URL): boolean {
  if (url.protocol === 'https:' || url.protocol === 'blob:') return true;
  return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
}

/** The URL's last non-empty path segment, decoded when possible. */
function nameFromUrl(url: URL): string | undefined {
  const segment = url.pathname
    .split('/')
    .filter(part => part !== '')
    .pop();
  if (segment === undefined) return undefined;
  try {
    return decodeURIComponent(segment) || undefined;
  } catch {
    return segment;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const nonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

/** Synchronous checks before anything mounts. Throws EditorError. */
export function validateInputs(
  files: readonly unknown[],
  limits: Pick<Required<InputLimits>, 'maxFiles' | 'maxFileSizeBytes'>,
  newId: () => string = () => crypto.randomUUID(),
  noun: InputNoun = 'Video',
): HostInput[] {
  const label = labelFor(noun);
  const plural = noun === 'Video' ? 'videos' : 'songs';
  if (files.length === 0) {
    throw new EditorError('E_NO_FILES', `No ${plural} were given.`);
  }
  if (files.length > limits.maxFiles) {
    throw new EditorError(
      'E_TOO_MANY_FILES',
      `${files.length} ${plural} were given; the limit is ${limits.maxFiles}.`,
    );
  }

  const seen = new Set<string>();
  const tooLarge = (index: number, inputId: string): EditorError =>
    new EditorError(
      'E_FILE_TOO_LARGE',
      `${label(index)}: the file is larger than the limit of ${
        limits.maxFileSizeBytes
      } bytes.`,
      { inputId },
    );

  const takeId = (value: unknown, index: number): string => {
    if (value === undefined) {
      const id = newId();
      seen.add(id);
      return id;
    }
    if (!nonEmptyString(value)) {
      throw new EditorError(
        'E_INVALID_INPUT',
        `${label(index)}: id must be a non-empty string.`,
      );
    }
    if (seen.has(value)) {
      throw new EditorError(
        'E_INVALID_INPUT',
        `${label(index)}: the id "${value}" is used more than once.`,
        { inputId: value },
      );
    }
    seen.add(value);
    return value;
  };

  return files.map((input: unknown, index): HostInput => {
    const one = readOne(input, index);
    if (isRecord(input) && typeof input.id === 'string') {
      return { ...one, hostId: input.id };
    }
    return one;
  });

  function readOne(input: unknown, index: number): HostInputKind {
    if (input instanceof Blob) {
      const id = takeId(undefined, index);
      if (input.size > limits.maxFileSizeBytes) throw tooLarge(index, id);
      const name =
        input instanceof File && input.name ? input.name : label(index);
      return { kind: 'blob', id, index, name, file: input };
    }
    if (!isRecord(input)) {
      throw new EditorError(
        'E_INVALID_INPUT',
        `${label(index)}: expected a File, a Blob or an input object.`,
      );
    }

    const id = takeId(input.id, index);
    const invalid = (reason: string): EditorError =>
      new EditorError('E_INVALID_INPUT', `${label(index)}: ${reason}`, {
        inputId: id,
      });
    if (input.name !== undefined && !nonEmptyString(input.name)) {
      throw invalid('name must be a non-empty string.');
    }
    const givenName = input.name as string | undefined;

    switch (input.type) {
      case 'file': {
        const file = input.file;
        if (!(file instanceof Blob)) throw invalid('file must be a Blob.');
        if (file.size > limits.maxFileSizeBytes) throw tooLarge(index, id);
        const name =
          givenName ??
          (file instanceof File && file.name ? file.name : label(index));
        return { kind: 'blob', id, index, name, file };
      }

      case 'url': {
        const raw = input.url;
        if (typeof raw !== 'string') throw invalid('url must be a string.');
        let url: URL;
        try {
          url = new URL(raw);
        } catch {
          throw invalid('url is not a valid URL.');
        }
        if (!isAllowedUrl(url)) throw invalid('url must use https: or blob:.');
        const headers = input.headers as UrlInput['headers'];
        const credentials = (input.credentials ?? 'omit') as RequestCredentials;
        const sizeBytes = input.sizeBytes;
        if (
          sizeBytes !== undefined &&
          (typeof sizeBytes !== 'number' ||
            !Number.isFinite(sizeBytes) ||
            sizeBytes < 0)
        ) {
          throw invalid('sizeBytes must be a non-negative number.');
        }
        if (sizeBytes !== undefined && sizeBytes > limits.maxFileSizeBytes) {
          throw tooLarge(index, id);
        }
        const result: HostInputKind = {
          kind: 'url',
          id,
          index,
          name: givenName ?? nameFromUrl(url) ?? label(index),
          url: raw,
          credentials,
        };
        if (headers !== undefined) result.headers = headers;
        if (sizeBytes !== undefined) result.sizeBytes = sizeBytes;
        return result;
      }

      case 'loader': {
        if (typeof input.load !== 'function') {
          throw invalid('load must be a function.');
        }
        if (givenName === undefined) throw invalid('name is required.');
        return {
          kind: 'loader',
          id,
          index,
          name: givenName,
          load: input.load as LoaderInput['load'],
        };
      }

      default:
        throw invalid('unknown input type.');
    }
  }
}

/** Resolves with the promise, or rejects with E_CANCELLED as soon as the signal aborts. */
function untilAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  cancelled: () => EditorError,
): Promise<T> {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) reject(cancelled());
        else resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(signal.aborted ? cancelled() : error);
      },
    );
  });
}

/**
 * Opens one input. A URL is read in byte ranges as it's needed (a
 * RemoteMedia), or whole when its server doesn't answer ranges. Called at
 * most once per input. Throws EditorError with inputId.
 */
export async function readInput(
  input: HostInput,
  options: {
    signal: AbortSignal;
    maxFileSizeBytes: number;
    fetchFn?: typeof fetch;
    noun?: InputNoun;
  },
): Promise<{ file: MediaBlob; name: string }> {
  const { signal, maxFileSizeBytes } = options;
  const inputId = input.id;
  const noun = options.noun ?? 'Video';
  const which = labelFor(noun)(input.index);
  const thing = noun === 'Video' ? 'video' : 'song';
  const cancelled = (): EditorError =>
    new EditorError('E_CANCELLED', `${which}: loading was cancelled.`, {
      inputId,
    });
  const tooLarge = (): EditorError =>
    new EditorError(
      'E_FILE_TOO_LARGE',
      `${which}: the file is larger than the limit of ${maxFileSizeBytes} bytes.`,
      { inputId },
    );
  const noAccess = (reason: string, cause?: unknown): EditorError =>
    new EditorError('E_URI_ACCESS', `${which}: ${reason}`, { inputId, cause });
  const guard = <T>(promise: Promise<T>): Promise<T> =>
    untilAborted(promise, signal, cancelled);

  if (signal.aborted) throw cancelled();

  switch (input.kind) {
    case 'blob':
      return { file: input.file, name: input.name };

    case 'loader': {
      let file: unknown;
      try {
        file = await guard(Promise.resolve().then(() => input.load(signal)));
      } catch (error) {
        if (signal.aborted) throw cancelled();
        throw noAccess(`the host could not load the ${thing}.`, error);
      }
      if (!(file instanceof Blob)) {
        throw new EditorError(
          'E_INVALID_INPUT',
          `${which}: load did not return a Blob.`,
          { inputId },
        );
      }
      if (file.size > maxFileSizeBytes) throw tooLarge();
      return { file, name: input.name };
    }

    case 'url': {
      const fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
      const video: HttpVideo = {
        url: input.url,
        credentials: input.credentials,
      };
      if (input.headers !== undefined) video.headers = input.headers;
      if (input.sizeBytes !== undefined) video.sizeBytes = input.sizeBytes;
      // A blob: URL is already in memory: read it whole.
      const local = input.url.startsWith('blob:');
      let opened: HttpOpened;
      try {
        opened = local
          ? {
              kind: 'whole',
              response: await guard(
                fetchFn(input.url, { credentials: input.credentials, signal }),
              ),
            }
          : await guard(openHttpVideo(video, { signal, fetchFn }));
      } catch (error) {
        if (signal.aborted) throw cancelled();
        throw noAccess(
          error instanceof HttpFailure
            ? error.message
            : `the ${thing} could not be downloaded.`,
          error,
        );
      }
      if (opened.kind === 'ranges') {
        const { reader } = opened;
        if (reader.size > maxFileSizeBytes) {
          reader.close?.();
          throw tooLarge();
        }
        // A <video> element can play the URL itself only without headers.
        const playable = input.headers === undefined ? input.url : null;
        return {
          file: new RemoteMedia(
            withBlockCache(reader),
            input.name,
            opened.lastModified,
            playable,
          ),
          name: input.name,
        };
      }
      const { response } = opened;
      const discard = (): void => {
        response.body?.cancel().catch(() => undefined);
      };
      if (!response.ok) {
        discard();
        throw noAccess(`the server answered HTTP ${response.status}.`);
      }
      const length = Number(response.headers.get('Content-Length'));
      if (Number.isFinite(length) && length > maxFileSizeBytes) {
        discard();
        throw tooLarge();
      }
      let file: Blob;
      try {
        file = await guard(response.blob());
      } catch (error) {
        if (signal.aborted) throw cancelled();
        throw noAccess(`the ${thing} could not be downloaded.`, error);
      }
      if (file.size > maxFileSizeBytes) throw tooLarge();
      return { file, name: input.name };
    }
  }
}

/** A song's own fields, checked. */
export type SongFieldsChecked = {
  title?: string;
  artist?: string;
  hints?: BeatHints;
};

/**
 * Checks a song input's title, artist and beat hints (their times are
 * checked when the song is analysed). Throws E_INVALID_INPUT.
 */
export function songFieldsOf(
  input: unknown,
  index: number,
  inputId: string,
): SongFieldsChecked {
  if (!isRecord(input)) return {};
  const invalid = (reason: string): EditorError =>
    new EditorError('E_INVALID_INPUT', `Song ${index + 1}: ${reason}`, {
      inputId,
    });
  const fields: SongFieldsChecked = {};
  for (const key of ['title', 'artist'] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (!nonEmptyString(value)) {
      throw invalid(`${key} must be a non-empty string.`);
    }
    fields[key] = value;
  }
  const beats = input.beats;
  if (beats !== undefined) {
    if (!isRecord(beats) || !Array.isArray(beats.beats)) {
      throw invalid('beats must be { beats: number[] }.');
    }
    fields.hints = beats as unknown as BeatHints;
  }
  return fields;
}

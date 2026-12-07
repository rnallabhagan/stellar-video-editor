import { MediaError, type RangeReader } from 'stellar-media-web';

/** Where a video is and how to ask for it. */
export type HttpVideo = {
  url: string;
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  credentials: RequestCredentials;
  /** The host's size hint, used when the server's answer doesn't tell. */
  sizeBytes?: number;
};

/** What the first request found out. */
export type HttpOpened =
  | {
      /** The server answers byte ranges: the video is read piece by piece. */
      kind: 'ranges';
      reader: RangeReader;
      lastModified: number;
    }
  | {
      /** No ranges: this answer carries the whole file. */
      kind: 'whole';
      response: Response;
    };

/** Why a request failed, for the caller's message. */
export class HttpFailure extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = 'HttpFailure';
  }
}

/** A failed piece of a video is tried this many times before giving up. */
const ATTEMPTS = 2;

/** "bytes 0-0/12345" → 12345; null when absent or "*". */
export function totalFromContentRange(value: string | null): number | null {
  const match = value ? /\/\s*(\d+)\s*$/.exec(value) : null;
  if (!match) return null;
  const total = Number(match[1]);
  return Number.isSafeInteger(total) ? total : null;
}

/** The headers for one request: a function is called each time (short-lived tokens). */
async function headersFor(video: HttpVideo, range: string): Promise<Headers> {
  const given =
    typeof video.headers === 'function' ? await video.headers() : video.headers;
  const headers = new Headers(given);
  headers.set('Range', range);
  return headers;
}

function abortError(): MediaError {
  return new MediaError('E_CANCELLED', 'Reading the video stopped.');
}

/**
 * Asks for the first byte. A server that answers ranges (206) gives the
 * size and a reader that fetches each piece as it's needed; one that
 * doesn't (200) has started sending the whole file, which the caller reads.
 * Throws HttpFailure (or the fetch's own error when the signal aborts).
 */
export async function openHttpVideo(
  video: HttpVideo,
  options: { signal: AbortSignal; fetchFn?: typeof fetch },
): Promise<HttpOpened> {
  const fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
  const first = await fetchFn(video.url, {
    credentials: video.credentials,
    headers: await headersFor(video, 'bytes=0-0'),
    signal: options.signal,
  });
  if (first.status === 200) return { kind: 'whole', response: first };
  first.body?.cancel().catch(() => undefined);
  if (first.status !== 206) {
    throw new HttpFailure(
      `the server answered HTTP ${first.status}.`,
      first.status,
    );
  }
  // Cross-origin, Content-Range is only readable when the server exposes
  // it; otherwise the host's size hint stands in.
  const size =
    totalFromContentRange(first.headers.get('Content-Range')) ??
    video.sizeBytes ??
    null;
  if (size === null) {
    throw new HttpFailure(
      'the video’s size is unknown: expose Content-Range or pass sizeBytes.',
    );
  }
  const modified = Date.parse(first.headers.get('Last-Modified') ?? '');
  return {
    kind: 'ranges',
    reader: createHttpRangeReader(video, size, {
      signal: options.signal,
      fetchFn,
    }),
    lastModified: Number.isFinite(modified) ? modified : 0,
  };
}

/**
 * Reads [start, end) of the video with one Range request each. Stops for
 * good when the signal aborts or `close()` is called.
 */
export function createHttpRangeReader(
  video: HttpVideo,
  size: number,
  options: { signal: AbortSignal; fetchFn: typeof fetch },
): RangeReader {
  const { fetchFn } = options;
  const stopper = new AbortController();
  const stop = (): void => stopper.abort();
  options.signal.addEventListener('abort', stop, { once: true });
  const signal = stopper.signal;

  const readOnce = async (start: number, end: number): Promise<Uint8Array> => {
    const response = await fetchFn(video.url, {
      credentials: video.credentials,
      headers: await headersFor(video, `bytes=${start}-${end - 1}`),
      signal,
    });
    if (response.status !== 206) {
      response.body?.cancel().catch(() => undefined);
      throw new HttpFailure(
        `the server answered HTTP ${response.status} for part of the video.`,
        response.status,
      );
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== end - start) {
      throw new HttpFailure('the server sent a different part of the video.');
    }
    return bytes;
  };

  return {
    size,
    async read(start, end) {
      const from = Math.max(0, start);
      const to = Math.min(size, end);
      if (to <= from) return new Uint8Array(0);
      let last: unknown;
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        if (signal.aborted) throw abortError();
        try {
          return await readOnce(from, to);
        } catch (error) {
          if (signal.aborted) throw abortError();
          last = error;
          // A client error other than an expired token won't change on retry.
          if (
            error instanceof HttpFailure &&
            error.status !== null &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 401 &&
            error.status !== 403 &&
            error.status !== 408
          ) {
            break;
          }
        }
      }
      throw new MediaError(
        'E_URI_ACCESS',
        last instanceof HttpFailure
          ? `The video couldn’t be read: ${last.message}`
          : 'The video couldn’t be read.',
        last,
      );
    },
    close() {
      options.signal.removeEventListener('abort', stop);
      stop();
    },
  };
}

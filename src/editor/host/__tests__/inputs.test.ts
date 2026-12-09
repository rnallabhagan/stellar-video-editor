import type { RemoteMedia } from 'stellar-media-web';
import { isRemote } from 'stellar-media-web';
import { EditorError, isEditorError } from '../../../errors';
import type { EditorErrorCode, InputLimits, VideoInput } from '../../../types';
import {
  DEFAULT_LIMITS,
  type HostInput,
  readInput,
  resolveLimits,
  songFieldsOf,
  validateInputs,
} from '../inputs';

const URL_WITH_TOKEN =
  'https://cdn.example.com/videos/My%20Beach.mp4?token=s3cret';
const TOKEN = 's3cret';
type LoaderLoad = Extract<HostInput, { kind: 'loader' }>['load'];

const ids = (): (() => string) => {
  let n = 0;
  return () => `id${++n}`;
};

/** Runs `run` and returns the EditorError it throws (sync or async). */
async function caught(run: () => unknown): Promise<EditorError> {
  try {
    await run();
  } catch (error) {
    if (isEditorError(error)) return error;
    throw error;
  }
  throw new Error('expected an EditorError');
}

/** Checks the code, and that the message never leaks the URL or token. */
async function expectError(
  run: () => unknown,
  code: EditorErrorCode,
  inputId?: string,
): Promise<EditorError> {
  const error = await caught(run);
  expect(error.code).toBe(code);
  if (inputId !== undefined) expect(error.inputId).toBe(inputId);
  expect(error.message).not.toContain('cdn.example.com');
  expect(error.message).not.toContain(TOKEN);
  return error;
}

const validate = (
  files: readonly unknown[],
  limits: InputLimits = {},
): HostInput[] =>
  validateInputs(files as VideoInput[], resolveLimits(limits), ids());

const one = (input: unknown, limits?: InputLimits): HostInput => {
  const [result] = validate([input], limits);
  if (!result) throw new Error('no result');
  return result;
};

describe('resolveLimits', () => {
  it('uses the defaults when nothing is given', () => {
    expect(resolveLimits()).toEqual(DEFAULT_LIMITS);
    expect(DEFAULT_LIMITS).toEqual({
      maxFiles: 20,
      maxFileSizeBytes: 4 * 1024 ** 3,
      maxDurationSec: 3600,
      maxAudioDurationSec: 600,
      maxAudioSizeBytes: 100 * 1024 ** 2,
    });
  });

  it('lets the host lower limits but clamps raised ones', () => {
    expect(
      resolveLimits({
        maxFiles: 3,
        maxFileSizeBytes: 1000,
        maxDurationSec: 10_000,
        maxAudioDurationSec: 120,
        maxAudioSizeBytes: 10 ** 10,
      }),
    ).toEqual({
      maxFiles: 3,
      maxFileSizeBytes: 1000,
      maxDurationSec: 3600,
      maxAudioDurationSec: 120,
      maxAudioSizeBytes: 100 * 1024 ** 2,
    });
    expect(resolveLimits({ maxFiles: 50 }).maxFiles).toBe(20);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects %s',
    async value => {
      await expectError(
        () => resolveLimits({ maxFileSizeBytes: value }),
        'E_INVALID_INPUT',
      );
      await expectError(
        () => resolveLimits({ maxFiles: value }),
        'E_INVALID_INPUT',
      );
    },
  );
});

describe('validateInputs', () => {
  it('rejects an empty list and too many files', async () => {
    await expectError(() => validate([]), 'E_NO_FILES');
    const blobs = [new Blob(['a']), new Blob(['b']), new Blob(['c'])];
    await expectError(
      () => validate(blobs, { maxFiles: 2 }),
      'E_TOO_MANY_FILES',
    );
    expect(validate(blobs, { maxFiles: 3 })).toHaveLength(3);
  });

  it('accepts bare Files and Blobs with generated ids and names', () => {
    const file = new File(['abc'], 'beach.mp4');
    const blob = new Blob(['x']);
    expect(validate([file, blob])).toEqual([
      { kind: 'blob', id: 'id1', index: 0, name: 'beach.mp4', file },
      { kind: 'blob', id: 'id2', index: 1, name: 'Video 2', file: blob },
    ]);
  });

  it('uses crypto.randomUUID by default', () => {
    const [input] = validateInputs([new Blob(['a'])], DEFAULT_LIMITS);
    expect(input?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('accepts file inputs and rejects ones without a Blob', async () => {
    const file = new File(['abc'], 'beach.mp4');
    expect(one({ type: 'file', file, id: 'a' })).toEqual({
      kind: 'blob',
      id: 'a',
      hostId: 'a',
      index: 0,
      name: 'beach.mp4',
      file,
    });
    expect(one({ type: 'file', file, name: 'Sunset' }).name).toBe('Sunset');
    const error = await expectError(
      () =>
        validate([new Blob(['a']), { type: 'file', file: 'nope', id: 'b' }]),
      'E_INVALID_INPUT',
      'b',
    );
    expect(error.message).toMatch(/^Video 2: /);
  });

  it('accepts url inputs and names them from the path', () => {
    const headers = { Authorization: `Bearer ${TOKEN}` };
    expect(
      one({ type: 'url', url: URL_WITH_TOKEN, headers, sizeBytes: 10 }),
    ).toEqual({
      kind: 'url',
      id: 'id1',
      index: 0,
      name: 'My Beach.mp4',
      url: URL_WITH_TOKEN,
      headers,
      credentials: 'omit',
      sizeBytes: 10,
    });
    const named = one({
      type: 'url',
      url: 'https://cdn.example.com/a/',
      credentials: 'include',
    });
    expect(named).toMatchObject({ name: 'a', credentials: 'include' });
    expect(one({ type: 'url', url: 'https://cdn.example.com/' }).name).toBe(
      'Video 1',
    );
    expect(
      one({ type: 'url', url: 'https://cdn.example.com/x.mp4', name: 'Clip' })
        .name,
    ).toBe('Clip');
  });

  it.each([
    'blob:https://app.example.com/0d5e3c1a',
    'http://localhost:5173/v.mp4',
    'http://127.0.0.1/v.mp4',
  ])('allows %s', url => {
    expect(one({ type: 'url', url }).kind).toBe('url');
  });

  it.each([
    `http://cdn.example.com/v.mp4?token=${TOKEN}`,
    `ftp://cdn.example.com/v.mp4?token=${TOKEN}`,
    `data:video/mp4;base64,${TOKEN}`,
    `not a url ${TOKEN} cdn.example.com`,
    42,
  ])('rejects the url %s without echoing it', async url => {
    const error = await expectError(
      () => validate([{ type: 'url', url, id: 'u' }]),
      'E_INVALID_INPUT',
      'u',
    );
    expect(error.message).toMatch(/^Video 1: /);
  });

  it('accepts loader inputs that have a load function and a name', async () => {
    const load = (): Promise<Blob> => Promise.resolve(new Blob(['a']));
    expect(one({ type: 'loader', load, name: 'Clip', id: 'l' })).toEqual({
      kind: 'loader',
      id: 'l',
      hostId: 'l',
      index: 0,
      name: 'Clip',
      load,
    });
    await expectError(
      () => validate([{ type: 'loader', name: 'Clip', id: 'l' }]),
      'E_INVALID_INPUT',
      'l',
    );
    await expectError(
      () => validate([{ type: 'loader', load, id: 'l' }]),
      'E_INVALID_INPUT',
      'l',
    );
    await expectError(
      () => validate([{ type: 'loader', load, name: '', id: 'l' }]),
      'E_INVALID_INPUT',
      'l',
    );
  });

  it.each([null, undefined, 'video.mp4', 7, {}, { type: 'stream' }])(
    'rejects %s',
    async input => {
      await expectError(() => validate([input]), 'E_INVALID_INPUT');
    },
  );

  it('rejects empty and duplicate ids, naming the duplicate', async () => {
    const file = new Blob(['a']);
    await expectError(
      () => validate([{ type: 'file', file, id: '' }]),
      'E_INVALID_INPUT',
    );
    const error = await expectError(
      () =>
        validate([
          { type: 'file', file, id: 'same' },
          { type: 'file', file, id: 'same' },
        ]),
      'E_INVALID_INPUT',
      'same',
    );
    expect(error.message).toContain('"same"');
    expect(error.message).toMatch(/^Video 2: /);
  });

  it('rejects files and url sizes over the limit', async () => {
    const big = new Blob(['12345']);
    expect(validate([big], { maxFileSizeBytes: 5 })).toHaveLength(1);
    await expectError(
      () => validate([big], { maxFileSizeBytes: 4 }),
      'E_FILE_TOO_LARGE',
      'id1',
    );
    await expectError(
      () =>
        validate([{ type: 'file', file: big, id: 'f' }], {
          maxFileSizeBytes: 4,
        }),
      'E_FILE_TOO_LARGE',
      'f',
    );
    await expectError(
      () =>
        validate(
          [{ type: 'url', url: URL_WITH_TOKEN, sizeBytes: 5, id: 'u' }],
          {
            maxFileSizeBytes: 4,
          },
        ),
      'E_FILE_TOO_LARGE',
      'u',
    );
  });
});

describe('readInput', () => {
  const live = (): AbortSignal => new AbortController().signal;
  const MAX = 1000;

  const urlInput = (extra: Partial<HostInput> = {}): HostInput =>
    ({
      kind: 'url',
      id: 'u',
      index: 1,
      name: 'beach.mp4',
      url: URL_WITH_TOKEN,
      credentials: 'omit',
      ...extra,
    } as HostInput);

  it('returns a blob input as is', async () => {
    const file = new File(['abc'], 'beach.mp4');
    const result = await readInput(
      { kind: 'blob', id: 'b', index: 0, name: 'Beach', file },
      { signal: live(), maxFileSizeBytes: MAX },
    );
    expect(result.file).toBe(file);
    expect(result.name).toBe('Beach');
  });

  describe('loader', () => {
    const loader = (
      load: Extract<HostInput, { kind: 'loader' }>['load'],
    ): HostInput => ({
      kind: 'loader',
      id: 'l',
      index: 0,
      name: 'Clip',
      load,
    });

    it('calls load once with the signal', async () => {
      const blob = new Blob(['abc']);
      const load = vi.fn<LoaderLoad>(() => Promise.resolve(blob));
      const signal = live();
      const result = await readInput(loader(load), {
        signal,
        maxFileSizeBytes: MAX,
      });
      expect(result).toEqual({ file: blob, name: 'Clip' });
      expect(load).toHaveBeenCalledTimes(1);
      expect(load).toHaveBeenCalledWith(signal, expect.any(Function));
    });

    it('reports progress from onProgress and from a Response body', async () => {
      const seen: number[] = [];
      const own = vi.fn<LoaderLoad>((_signal, onProgress) => {
        onProgress?.(0.5);
        return Promise.resolve(new Blob(['abc']));
      });
      await readInput(loader(own), {
        signal: live(),
        maxFileSizeBytes: MAX,
        onProgress: f => seen.push(f),
      });
      expect(seen).toEqual([0.5, 1]);

      seen.length = 0;
      const body = new Response('abcdef', {
        headers: { 'content-length': '6', 'content-type': 'video/mp4' },
      });
      const result = await readInput(
        loader(() => Promise.resolve(body)),
        {
          signal: live(),
          maxFileSizeBytes: MAX,
          onProgress: f => seen.push(f),
        },
      );
      expect(result.file.size).toBe(6);
      expect(seen.at(-1)).toBe(1);
    });

    it('stream: readable at once, the rest read as it comes in', async () => {
      let push!: (bytes: Uint8Array | null) => void;
      const body = new ReadableStream<Uint8Array>({
        start: controller => {
          push = bytes =>
            bytes ? controller.enqueue(bytes) : controller.close();
        },
      });
      const response = new Response(body, {
        headers: { 'content-length': '4', 'content-type': 'video/mp4' },
      });
      const seen: number[] = [];
      const read = await readInput(
        loader(() => Promise.resolve(response)),
        {
          signal: live(),
          maxFileSizeBytes: MAX,
          onProgress: f => seen.push(f),
          stream: true,
        },
      );
      // Answered before any byte came in.
      expect(read.complete).toBeDefined();
      const media = read.file as RemoteMedia;
      expect(media.size).toBe(4);
      const firstTwo = media.reader.read(0, 2);
      push(new Uint8Array([1, 2]));
      expect(await firstTwo).toEqual(new Uint8Array([1, 2]));
      push(new Uint8Array([3, 4]));
      push(null);
      const whole = await read.complete;
      expect(whole?.size).toBe(4);
      expect(seen).toEqual([0.5, 1]);
    });

    it('stream: a download that stops fails the file and complete', async () => {
      const body = new ReadableStream<Uint8Array>({
        start: controller => {
          controller.enqueue(new Uint8Array([1]));
          controller.error(new Error('offline'));
        },
      });
      const read = await readInput(
        loader(() =>
          Promise.resolve(
            new Response(body, { headers: { 'content-length': '4' } }),
          ),
        ),
        { signal: live(), maxFileSizeBytes: MAX, stream: true },
      );
      await expect(read.complete).rejects.toMatchObject({
        code: 'E_URI_ACCESS',
      });
      await expect(
        (read.file as RemoteMedia).reader.read(0, 4),
      ).rejects.toThrow('offline');
    });

    it('rejects a result that is not a Blob', async () => {
      await expectError(
        () =>
          readInput(
            loader(() => Promise.resolve('nope' as unknown as Blob)),
            { signal: live(), maxFileSizeBytes: MAX },
          ),
        'E_INVALID_INPUT',
        'l',
      );
    });

    it('rejects a Blob over the limit', async () => {
      await expectError(
        () =>
          readInput(
            loader(() => Promise.resolve(new Blob(['12345']))),
            {
              signal: live(),
              maxFileSizeBytes: 4,
            },
          ),
        'E_FILE_TOO_LARGE',
        'l',
      );
    });

    it('turns a rejection into E_URI_ACCESS with the cause', async () => {
      const cause = new Error('sdk failed');
      const error = await expectError(
        () =>
          readInput(
            loader(() => Promise.reject(cause)),
            {
              signal: live(),
              maxFileSizeBytes: MAX,
            },
          ),
        'E_URI_ACCESS',
        'l',
      );
      expect(error.cause).toBe(cause);
    });

    it('is cancelled when the signal aborts, even if load ignores it', async () => {
      const controller = new AbortController();
      const pending = readInput(
        loader(() => new Promise<Blob>(() => undefined)),
        { signal: controller.signal, maxFileSizeBytes: MAX },
      );
      controller.abort();
      await expectError(() => pending, 'E_CANCELLED', 'l');
    });

    it('does not call load when already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      const load = vi.fn(() => Promise.resolve(new Blob(['a'])));
      await expectError(
        () =>
          readInput(loader(load), {
            signal: controller.signal,
            maxFileSizeBytes: MAX,
          }),
        'E_CANCELLED',
        'l',
      );
      expect(load).not.toHaveBeenCalled();
    });
  });

  describe('url', () => {
    /** A server that answers Range requests for [body]; records what it was asked. */
    const rangeServer = (
      body: string,
      options: {
        exposeRange?: boolean;
        lastModified?: string;
        fail?: (call: number) => number | null;
      } = {},
    ) => {
      const bytes = new TextEncoder().encode(body);
      const asked: { range: string | null; auth: string | null }[] = [];
      const fetchFn = vi.fn<typeof fetch>((_url, init) => {
        const headers = new Headers(init?.headers);
        const range = headers.get('Range');
        asked.push({ range, auth: headers.get('Authorization') });
        const failWith = options.fail?.(asked.length);
        if (failWith)
          return Promise.resolve(new Response('', { status: failWith }));
        const match = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
        if (!match) return Promise.resolve(new Response(bytes));
        const start = Number(match[1]);
        const end = Math.min(Number(match[2]), bytes.length - 1);
        const out = new Headers();
        if (options.exposeRange !== false) {
          out.set('Content-Range', `bytes ${start}-${end}/${bytes.length}`);
        }
        if (options.lastModified)
          out.set('Last-Modified', options.lastModified);
        return Promise.resolve(
          new Response(bytes.slice(start, end + 1), {
            status: 206,
            headers: out,
          }),
        );
      });
      return { fetchFn, asked };
    };
    const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

    it('reads a ranged server piece by piece, never whole', async () => {
      const { fetchFn, asked } = rangeServer('abcdefghij', {
        lastModified: 'Wed, 21 Oct 2026 07:28:00 GMT',
      });
      const result = await readInput(
        urlInput({ headers: { Authorization: `Bearer ${TOKEN}` } }),
        { signal: live(), maxFileSizeBytes: MAX, fetchFn },
      );
      expect(result.name).toBe('beach.mp4');
      const file = result.file;
      if (!isRemote(file)) throw new Error('expected a remote video');
      expect(file.size).toBe(10);
      expect(file.lastModified).toBe(
        Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'),
      );
      // With headers, a <video> element couldn't play the URL itself.
      expect(file.playableUrl).toBeNull();
      expect(text(await file.reader.read(2, 5))).toBe('cde');
      expect(asked).toEqual([
        { range: 'bytes=0-0', auth: `Bearer ${TOKEN}` },
        // Reads are rounded out to blocks (here the whole small file).
        { range: 'bytes=0-9', auth: `Bearer ${TOKEN}` },
      ]);
      // The same part again comes from memory.
      expect(text(await file.reader.read(3, 6))).toBe('def');
      expect(asked).toHaveLength(2);
      expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit' });
    });

    it('calls a headers function for every request and passes credentials', async () => {
      const { fetchFn, asked } = rangeServer('abcdef');
      let n = 0;
      const headers = vi.fn(() =>
        Promise.resolve({ Authorization: `Bearer t${++n}` }),
      );
      const result = await readInput(
        urlInput({ headers, credentials: 'include' }),
        { signal: live(), maxFileSizeBytes: MAX, fetchFn },
      );
      if (!isRemote(result.file)) throw new Error('expected a remote video');
      await result.file.reader.read(0, 3);
      expect(headers).toHaveBeenCalledTimes(2);
      expect(asked.map(a => a.auth)).toEqual(['Bearer t1', 'Bearer t2']);
      expect(fetchFn.mock.calls[1]?.[1]).toMatchObject({
        credentials: 'include',
      });
    });

    it('gives a playable URL when no headers are needed', async () => {
      const { fetchFn } = rangeServer('abc');
      const result = await readInput(urlInput(), {
        signal: live(),
        maxFileSizeBytes: MAX,
        fetchFn,
      });
      if (!isRemote(result.file)) throw new Error('expected a remote video');
      expect(result.file.playableUrl).toBe(URL_WITH_TOKEN);
    });

    it('uses the size hint when Content-Range is not exposed', async () => {
      const { fetchFn } = rangeServer('abcdef', { exposeRange: false });
      const result = await readInput(urlInput({ sizeBytes: 6 }), {
        signal: live(),
        maxFileSizeBytes: MAX,
        fetchFn,
      });
      expect(result.file.size).toBe(6);
      const error = await expectError(
        () =>
          readInput(urlInput(), {
            signal: live(),
            maxFileSizeBytes: MAX,
            fetchFn,
          }),
        'E_URI_ACCESS',
        'u',
      );
      expect(error.message).toContain('sizeBytes');
    });

    it('rejects a ranged video over the limit', async () => {
      const { fetchFn } = rangeServer('abcdef');
      await expectError(
        () =>
          readInput(urlInput(), {
            signal: live(),
            maxFileSizeBytes: 5,
            fetchFn,
          }),
        'E_FILE_TOO_LARGE',
        'u',
      );
    });

    it('tries a failed piece once more, but not a client error', async () => {
      const flaky = rangeServer('abcdef', {
        fail: call => (call === 2 ? 503 : null),
      });
      const first = await readInput(urlInput(), {
        signal: live(),
        maxFileSizeBytes: MAX,
        fetchFn: flaky.fetchFn,
      });
      if (!isRemote(first.file)) throw new Error('expected a remote video');
      expect(text(await first.file.reader.read(1, 3))).toBe('bc');
      expect(flaky.asked).toHaveLength(3);

      const gone = rangeServer('abcdef', {
        fail: call => (call >= 2 ? 404 : null),
      });
      const second = await readInput(urlInput(), {
        signal: live(),
        maxFileSizeBytes: MAX,
        fetchFn: gone.fetchFn,
      });
      if (!isRemote(second.file)) throw new Error('expected a remote video');
      await expect(second.file.reader.read(1, 3)).rejects.toMatchObject({
        code: 'E_URI_ACCESS',
      });
      expect(gone.asked).toHaveLength(2);
    });

    it('stops reading once closed or aborted', async () => {
      const controller = new AbortController();
      const { fetchFn } = rangeServer('abcdef');
      const result = await readInput(urlInput(), {
        signal: controller.signal,
        maxFileSizeBytes: MAX,
        fetchFn,
      });
      if (!isRemote(result.file)) throw new Error('expected a remote video');
      controller.abort();
      await expect(result.file.reader.read(0, 2)).rejects.toMatchObject({
        code: 'E_CANCELLED',
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('reads the whole file when the server ignores Range', async () => {
      const fetchFn = vi.fn<typeof fetch>(() =>
        Promise.resolve(new Response('abcdef', { status: 200 })),
      );
      const signal = live();
      const result = await readInput(urlInput(), {
        signal,
        maxFileSizeBytes: MAX,
        fetchFn,
      });
      const file = result.file;
      if (isRemote(file)) throw new Error('expected a whole file');
      expect(await file.text()).toBe('abcdef');
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(fetchFn.mock.calls[0]?.[1]?.signal).toBe(signal);
    });

    it('reads a blob: URL whole, without a Range header', async () => {
      const fetchFn = vi.fn<typeof fetch>(() =>
        Promise.resolve(new Response('abc')),
      );
      const result = await readInput(urlInput({ url: 'blob:https://app/x' }), {
        signal: live(),
        maxFileSizeBytes: MAX,
        fetchFn,
      });
      expect(isRemote(result.file)).toBe(false);
      expect(fetchFn.mock.calls[0]?.[1]?.headers).toBeUndefined();
    });

    it('reports a non-2xx status without the URL', async () => {
      const fetchFn = (() =>
        Promise.resolve(
          new Response(`denied ${TOKEN}`, { status: 403 }),
        )) as typeof fetch;
      const error = await expectError(
        () =>
          readInput(urlInput(), {
            signal: live(),
            maxFileSizeBytes: MAX,
            fetchFn,
          }),
        'E_URI_ACCESS',
        'u',
      );
      expect(error.message).toContain('403');
      expect(error.message).toMatch(/^Video 2: /);
    });

    it('rejects a Content-Length over the limit before reading the body', async () => {
      const response = new Response('abc', {
        headers: { 'Content-Length': '5000' },
      });
      const blob = vi.spyOn(response, 'blob');
      const fetchFn = (() => Promise.resolve(response)) as typeof fetch;
      await expectError(
        () =>
          readInput(urlInput(), {
            signal: live(),
            maxFileSizeBytes: MAX,
            fetchFn,
          }),
        'E_FILE_TOO_LARGE',
        'u',
      );
      expect(blob).not.toHaveBeenCalled();
    });

    it('rejects a body over the limit', async () => {
      const fetchFn = (() =>
        Promise.resolve(new Response('12345'))) as typeof fetch;
      await expectError(
        () =>
          readInput(urlInput(), {
            signal: live(),
            maxFileSizeBytes: 4,
            fetchFn,
          }),
        'E_FILE_TOO_LARGE',
        'u',
      );
    });

    it('turns network errors into E_URI_ACCESS with the cause', async () => {
      const cause = new TypeError(`Failed to fetch ${URL_WITH_TOKEN}`);
      const fetchFn = (() => Promise.reject(cause)) as typeof fetch;
      const error = await expectError(
        () =>
          readInput(urlInput(), {
            signal: live(),
            maxFileSizeBytes: MAX,
            fetchFn,
          }),
        'E_URI_ACCESS',
        'u',
      );
      expect(error.cause).toBe(cause);
    });

    it('turns a failing headers function into E_URI_ACCESS', async () => {
      const cause = new Error('token refresh failed');
      const fetchFn = vi.fn() as unknown as typeof fetch;
      const error = await expectError(
        () =>
          readInput(urlInput({ headers: () => Promise.reject(cause) }), {
            signal: live(),
            maxFileSizeBytes: MAX,
            fetchFn,
          }),
        'E_URI_ACCESS',
        'u',
      );
      expect(error.cause).toBe(cause);
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('is cancelled when aborted before the fetch', async () => {
      const controller = new AbortController();
      controller.abort();
      const fetchFn = vi.fn() as unknown as typeof fetch;
      await expectError(
        () =>
          readInput(urlInput(), {
            signal: controller.signal,
            maxFileSizeBytes: MAX,
            fetchFn,
          }),
        'E_CANCELLED',
        'u',
      );
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('is cancelled when aborted during the fetch', async () => {
      const controller = new AbortController();
      const fetchFn = ((_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        })) as typeof fetch;
      const pending = readInput(urlInput(), {
        signal: controller.signal,
        maxFileSizeBytes: MAX,
        fetchFn,
      });
      controller.abort();
      await expectError(() => pending, 'E_CANCELLED', 'u');
    });

    it('uses globalThis.fetch by default', async () => {
      const spy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('abc'));
      try {
        const result = await readInput(urlInput(), {
          signal: live(),
          maxFileSizeBytes: MAX,
        });
        expect(result.file.size).toBe(3);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
    });
  });
});

describe('song inputs', () => {
  it('are labelled as songs and checked against the song size limit', async () => {
    const limits = { maxFiles: 1, maxFileSizeBytes: 5 };
    const big = new File(['123456'], 'loud.mp3');
    const error = await expectError(
      () => validateInputs([big], limits, undefined, 'Song'),
      'E_FILE_TOO_LARGE',
    );
    expect(error.message).toContain('Song 1');
    await expectError(
      () => validateInputs([], limits, undefined, 'Song'),
      'E_NO_FILES',
    );
  });

  it('checks title, artist and the shape of beat hints', async () => {
    expect(
      songFieldsOf(
        {
          type: 'file',
          title: 'Sunrise',
          artist: 'Band',
          beats: { beats: [1] },
        },
        0,
        's',
      ),
    ).toEqual({ title: 'Sunrise', artist: 'Band', hints: { beats: [1] } });
    expect(songFieldsOf(new Blob(['a']), 0, 'x')).toEqual({});
    const error = await expectError(
      () => songFieldsOf({ title: '' }, 2, 's3'),
      'E_INVALID_INPUT',
      's3',
    );
    expect(error.message).toContain('Song 3: title');
    await expectError(
      () => songFieldsOf({ beats: [1, 2] }, 0, 's'),
      'E_INVALID_INPUT',
      's',
    );
  });
});

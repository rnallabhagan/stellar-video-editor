import { describe, expect, it, vi } from 'vitest';
import {
  RemoteMedia,
  fromWorker,
  isRemote,
  toWorker,
  withBlockCache,
  type RangeReader,
} from '../remoteMedia';

/** A reader over 0, 1, 2, … that records every range asked for. */
function countingReader(
  size: number,
): RangeReader & { asked: [number, number][] } {
  const asked: [number, number][] = [];
  return {
    size,
    asked,
    read: vi.fn((start: number, end: number) => {
      asked.push([start, end]);
      return Promise.resolve(
        Uint8Array.from({ length: end - start }, (_, i) => (start + i) % 256),
      );
    }),
    close: vi.fn(),
  };
}

const expected = (start: number, end: number): number[] =>
  Array.from({ length: end - start }, (_, i) => (start + i) % 256);

describe('withBlockCache', () => {
  it('rounds reads out to blocks and serves repeats from memory', async () => {
    const inner = countingReader(100);
    const cached = withBlockCache(inner, { blockBytes: 10, maxBytes: 1000 });
    expect(Array.from(await cached.read(3, 17))).toEqual(expected(3, 17));
    expect(inner.asked).toEqual([[0, 20]]);
    expect(Array.from(await cached.read(12, 15))).toEqual(expected(12, 15));
    expect(inner.asked).toHaveLength(1);
  });

  it('fetches only the missing blocks, neighbours in one request', async () => {
    const inner = countingReader(100);
    const cached = withBlockCache(inner, { blockBytes: 10, maxBytes: 1000 });
    await cached.read(20, 30);
    expect(Array.from(await cached.read(5, 45))).toEqual(expected(5, 45));
    expect(inner.asked).toEqual([
      [20, 30],
      [0, 20],
      [30, 50],
    ]);
  });

  it('shares a block that is still on its way', async () => {
    const inner = countingReader(100);
    const cached = withBlockCache(inner, { blockBytes: 10, maxBytes: 1000 });
    const [a, b] = await Promise.all([cached.read(0, 5), cached.read(5, 10)]);
    expect(Array.from(a)).toEqual(expected(0, 5));
    expect(Array.from(b)).toEqual(expected(5, 10));
    expect(inner.asked).toHaveLength(1);
  });

  it('handles the short last block and clamps to the size', async () => {
    const inner = countingReader(25);
    const cached = withBlockCache(inner, { blockBytes: 10, maxBytes: 1000 });
    expect(Array.from(await cached.read(18, 40))).toEqual(expected(18, 25));
    expect(inner.asked).toEqual([[10, 25]]);
  });

  it('forgets the least recently used blocks past its budget', async () => {
    const inner = countingReader(100);
    const cached = withBlockCache(inner, { blockBytes: 10, maxBytes: 20 });
    await cached.read(0, 10);
    await cached.read(10, 20);
    await cached.read(0, 10); // block 0 is now the newest
    await cached.read(20, 30); // evicts block 1
    inner.asked.length = 0;
    await cached.read(0, 10);
    expect(inner.asked).toEqual([]);
    await cached.read(10, 20);
    expect(inner.asked).toEqual([[10, 20]]);
  });

  it('tries a failed block again on the next read', async () => {
    let fail = true;
    const inner: RangeReader = {
      size: 10,
      read: vi.fn((start: number, end: number) =>
        fail
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(new Uint8Array(end - start)),
      ),
    };
    const cached = withBlockCache(inner, { blockBytes: 10 });
    await expect(cached.read(0, 5)).rejects.toThrow('offline');
    fail = false;
    await expect(cached.read(0, 5)).resolves.toHaveLength(5);
    expect(inner.read).toHaveBeenCalledTimes(2);
  });

  it('closes the reader under it', () => {
    const inner = countingReader(10);
    withBlockCache(inner).close?.();
    expect(inner.close).toHaveBeenCalled();
  });
});

describe('toWorker / fromWorker', () => {
  it('passes a Blob through unchanged', () => {
    const blob = new Blob(['abc']);
    const sent = toWorker(blob);
    expect(sent.value).toBe(blob);
    expect(sent.transfer).toEqual([]);
    expect(fromWorker(sent.value)).toBe(blob);
  });

  it('reads a remote video across a port, from the page’s reader', async () => {
    const inner = countingReader(1000);
    const media = new RemoteMedia(inner, 'beach.mp4', 1234);
    const sent = toWorker(media);
    expect(sent.transfer).toHaveLength(1);
    const there = fromWorker(sent.value);
    if (!isRemote(there)) throw new Error('expected a remote video');
    expect(there.size).toBe(1000);
    expect(there.name).toBe('beach.mp4');
    expect(there.lastModified).toBe(1234);
    expect(Array.from(await there.reader.read(300, 310))).toEqual(
      expected(300, 310),
    );
    expect(inner.asked).toEqual([[300, 310]]);
    there.reader.close?.();
    sent.release();
  });

  it('carries a failed read back as E_URI_ACCESS', async () => {
    const media = new RemoteMedia(
      { size: 10, read: () => Promise.reject(new Error('HTTP 500')) },
      'x.mp4',
      0,
    );
    const sent = toWorker(media);
    const there = fromWorker(sent.value);
    if (!isRemote(there)) throw new Error('expected a remote video');
    await expect(there.reader.read(0, 5)).rejects.toMatchObject({
      code: 'E_URI_ACCESS',
      message: 'HTTP 500',
    });
    there.reader.close?.();
    sent.release();
  });

  it('rejects reads still waiting when the worker side closes', async () => {
    const media = new RemoteMedia(
      { size: 10, read: () => new Promise<Uint8Array>(() => undefined) },
      'x.mp4',
      0,
    );
    const sent = toWorker(media);
    const there = fromWorker(sent.value);
    if (!isRemote(there)) throw new Error('expected a remote video');
    const pending = there.reader.read(0, 5);
    there.reader.close?.();
    await expect(pending).rejects.toMatchObject({ code: 'E_CANCELLED' });
    sent.release();
  });
});

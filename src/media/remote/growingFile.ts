import { MediaError } from '../errors';
import type { RangeReader } from './remoteMedia';

/**
 * A file still downloading, readable already: a read waits until its
 * bytes have arrived, then answers. So the analysis can start on the first
 * frames while the rest comes in (and read in step with the download).
 * The size must be known up front (Content-Length or the host's size).
 * A file whose index (moov) sits at its end simply waits for the end.
 */
export class GrowingFile implements RangeReader {
  /** Bytes in so far, in order (dropped once the whole file is a Blob). */
  private parts: Uint8Array[] = [];
  /** Where each part starts in the file. */
  private starts: number[] = [];
  private received = 0;
  private whole: Blob | null = null;
  private failure: Error | null = null;
  private closed = false;
  /** Reads waiting for bytes not in yet. */
  private waiting: {
    end: number;
    resolve: () => void;
    reject: (error: Error) => void;
  }[] = [];

  constructor(readonly size: number, private readonly type = '') {}

  /** Bytes in so far. */
  get loaded(): number {
    return this.received;
  }

  /** The next downloaded bytes. */
  push(bytes: Uint8Array): void {
    if (this.closed || this.whole) return;
    this.parts.push(bytes);
    this.starts.push(this.received);
    this.received += bytes.byteLength;
    this.wake();
  }

  /** The download is complete: the file as one Blob from now on. */
  finish(): Blob {
    if (this.whole) return this.whole;
    if (this.received !== this.size) {
      throw new MediaError(
        'E_URI_ACCESS',
        `The download ended at ${this.received} of ${this.size} bytes.`,
      );
    }
    this.whole = new Blob(this.parts as BlobPart[], { type: this.type });
    this.parts = [];
    this.starts = [];
    this.wake();
    return this.whole;
  }

  /** The download stopped: every read waiting, and every later one, fails. */
  fail(error: Error): void {
    if (this.whole) return;
    this.failure = error;
    this.parts = [];
    this.starts = [];
    this.wake();
  }

  async read(start: number, end: number): Promise<Uint8Array> {
    const to = Math.min(end, this.size);
    if (to <= start) return new Uint8Array(0);
    await this.until(to);
    if (this.whole) {
      return new Uint8Array(await this.whole.slice(start, to).arrayBuffer());
    }
    return this.copy(start, to);
  }

  close(): void {
    this.closed = true;
    this.fail(new MediaError('E_CANCELLED', 'The video was closed.'));
  }

  private until(end: number): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.whole || this.received >= end) return Promise.resolve();
    return new Promise((resolve, reject) =>
      this.waiting.push({ end, resolve, reject }),
    );
  }

  private wake(): void {
    const still: typeof this.waiting = [];
    for (const w of this.waiting) {
      if (this.failure) w.reject(this.failure);
      else if (this.whole || this.received >= w.end) w.resolve();
      else still.push(w);
    }
    this.waiting = still;
  }

  /** Bytes [start, end) from the parts in so far (all of them are in). */
  private copy(start: number, end: number): Uint8Array {
    const out = new Uint8Array(end - start);
    // The last part starting at or before [start].
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid] <= start) lo = mid;
      else hi = mid - 1;
    }
    let at = 0;
    for (let i = lo; i < this.parts.length && at < out.length; i++) {
      const partStart = this.starts[i];
      const part = this.parts[i];
      const from = Math.max(start, partStart) - partStart;
      const to = Math.min(end, partStart + part.byteLength) - partStart;
      out.set(part.subarray(from, to), at);
      at += to - from;
    }
    return out;
  }
}

/** A decoded frame as the feeder needs it (Mediabunny VideoSample). */
export type TimedFrame = { timestamp: number; close: () => void };

/** Frames decoded ahead of the one showing (memory vs smoothness). */
export const FRAMES_AHEAD = 6;
/** A frame due within this much of its time counts as due (float rounding). */
const EPS = 1e-6;

/**
 * Decodes one segment's frames ahead of the playhead and hands out the one
 * showing at a source time; frames already shown are let go (closed). Fed
 * by an async iterator (Mediabunny `VideoSampleSink.samples`).
 */
export class SegmentFeeder<F extends TimedFrame> {
  private queue: F[] = [];
  private done = false;
  private pulling = false;
  private closed = false;

  constructor(
    private readonly frames: AsyncGenerator<F>,
    private readonly ahead = FRAMES_AHEAD,
  ) {
    void this.pull();
  }

  /** Decoded frames waiting (for tests and stats). */
  get buffered(): number {
    return this.queue.length;
  }

  /**
   * The frame showing at source second [sec]: the last decoded one whose
   * time has come. null when it isn't decoded yet (the picture holds).
   */
  frameAt(sec: number): F | null {
    while (this.queue.length > 1 && this.queue[1].timestamp <= sec + EPS) {
      this.queue.shift()?.close();
    }
    void this.pull();
    const first = this.queue[0];
    return first && first.timestamp <= sec + EPS ? first : null;
  }

  close(): void {
    this.closed = true;
    for (const frame of this.queue) frame.close();
    this.queue = [];
    void this.frames.return(undefined);
  }

  private async pull(): Promise<void> {
    if (this.pulling || this.done || this.closed) return;
    this.pulling = true;
    try {
      while (!this.closed && !this.done && this.queue.length < this.ahead) {
        const next = await this.frames.next();
        if (next.done) this.done = true;
        else if (this.closed) next.value.close();
        else this.queue.push(next.value);
      }
    } catch {
      this.done = true; // a decode error ends this segment; the picture holds
    } finally {
      this.pulling = false;
    }
  }
}

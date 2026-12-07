/**
 * Turns decoded sound of any rate and channel count into mono at one
 * rate, a block at a time, so a whole song is never held in memory.
 *
 * Each output sample is the mean of the input over its own time span (a
 * box filter): cheap, and it keeps the highest frequencies (cymbals, hiss)
 * from folding down into the bass and mids when a 44.1 or 48 kHz song is
 * brought down to 22.05 kHz.
 * Going up (a rare low-rate file), samples are held.
 */
export class MonoResampler {
  /** Input samples per output sample. */
  private readonly ratio: number;
  /** Input samples seen so far. */
  private index = 0;
  /** Where the output sample being filled ends, in input samples. */
  private end: number;
  private sum = 0;
  private out: Float32Array;

  constructor(inputRate: number, readonly outputRate: number) {
    this.ratio = inputRate / outputRate;
    this.end = this.ratio;
    this.out = new Float32Array(4096);
  }

  /**
   * Adds interleaved samples ([channels] per frame, −1…1) and returns the
   * mono samples completed by them. The returned array is reused by the
   * next call.
   */
  push(interleaved: Float32Array, channels: number): Float32Array {
    const frames = Math.floor(interleaved.length / channels);
    const most = Math.ceil(frames / this.ratio) + 2;
    if (this.out.length < most) this.out = new Float32Array(most);
    const { ratio, out } = this;
    let written = 0;
    let { index, end, sum } = this;
    for (let f = 0; f < frames; f++) {
      let mono = 0;
      const base = f * channels;
      for (let c = 0; c < channels; c++) mono += interleaved[base + c];
      mono /= channels;
      let from = index;
      const to = index + 1;
      while (to >= end) {
        sum += mono * (end - from);
        out[written++] = sum / ratio;
        sum = 0;
        from = end;
        end += ratio;
      }
      sum += mono * (to - from);
      index = to;
    }
    this.index = index;
    this.end = end;
    this.sum = sum;
    return out.subarray(0, written);
  }
}

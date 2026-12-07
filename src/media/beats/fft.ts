/**
 * Magnitude spectra of real frames of one power-of-two size. The tables
 * and work buffers are made once: a song needs tens of thousands of
 * spectra, so nothing is allocated per frame.
 */
export class MagnitudeFft {
  readonly size: number;
  private readonly reversed: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`FFT size ${size} is not a power of two.`);
    }
    this.size = size;
    this.reversed = new Uint32Array(size);
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      this.reversed[i] = j;
    }
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let k = 0; k < size / 2; k++) {
      this.cos[k] = Math.cos((-2 * Math.PI * k) / size);
      this.sin[k] = Math.sin((-2 * Math.PI * k) / size);
    }
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
  }

  /** Writes |X[k]| for k = 0 … size/2 of [frame] into [out]. */
  magnitudes(frame: ArrayLike<number>, out: Float64Array): void {
    const { size, re, im, reversed, cos, sin } = this;
    for (let i = 0; i < size; i++) {
      re[reversed[i]] = frame[i];
      im[i] = 0;
    }
    for (let half = 1, step = size >> 1; half < size; half <<= 1, step >>= 1) {
      for (let start = 0; start < size; start += half << 1) {
        for (let k = 0; k < half; k++) {
          const a = start + k;
          const b = a + half;
          const wRe = cos[k * step];
          const wIm = sin[k * step];
          const tRe = re[b] * wRe - im[b] * wIm;
          const tIm = re[b] * wIm + im[b] * wRe;
          re[b] = re[a] - tRe;
          im[b] = im[a] - tIm;
          re[a] += tRe;
          im[a] += tIm;
        }
      }
    }
    for (let k = 0; k <= size >> 1; k++) out[k] = Math.hypot(re[k], im[k]);
  }
}

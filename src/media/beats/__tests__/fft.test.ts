import { MagnitudeFft } from '../fft';

describe('MagnitudeFft', () => {
  it('puts a pure tone in its bin', () => {
    const n = 64;
    const frame = Float64Array.from({ length: n }, (_, i) =>
      Math.cos((2 * Math.PI * 5 * i) / n),
    );
    const out = new Float64Array(n / 2 + 1);
    new MagnitudeFft(n).magnitudes(frame, out);
    expect(out.indexOf(Math.max(...out))).toBe(5);
    expect(out[5]).toBeCloseTo(n / 2, 6);
  });

  it('matches a plain DFT, frame after frame with the same buffers', () => {
    const n = 32;
    const fft = new MagnitudeFft(n);
    const out = new Float64Array(n / 2 + 1);
    let seed = 3;
    for (let round = 0; round < 3; round++) {
      const frame = Float64Array.from({ length: n }, () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647 - 0.5;
      });
      fft.magnitudes(frame, out);
      for (let k = 0; k <= n / 2; k++) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < n; i++) {
          re += frame[i] * Math.cos((-2 * Math.PI * k * i) / n);
          im += frame[i] * Math.sin((-2 * Math.PI * k * i) / n);
        }
        expect(out[k]).toBeCloseTo(Math.hypot(re, im), 9);
      }
    }
  });

  it('refuses a size that is not a power of two', () => {
    expect(() => new MagnitudeFft(1000)).toThrow('power of two');
  });
});

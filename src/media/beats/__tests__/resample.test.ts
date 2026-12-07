import { MonoResampler } from '../resample';

function tone(
  hz: number,
  rate: number,
  sec: number,
  channels = 1,
): Float32Array {
  const frames = Math.round(rate * sec);
  const out = new Float32Array(frames * channels);
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < channels; c++) {
      out[f * channels + c] = 0.5 * Math.sin((2 * Math.PI * hz * f) / rate);
    }
  }
  return out;
}

const rms = (a: Float32Array): number =>
  Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe('MonoResampler', () => {
  it('halves 44.1 kHz to 22.05 kHz, keeping a low tone', () => {
    const r = new MonoResampler(44100, 22050);
    const out = Float32Array.from(r.push(tone(220, 44100, 1), 1));
    expect(out.length).toBe(22050);
    expect(rms(out)).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });

  it('brings 48 kHz stereo to mono at the right length, block by block', () => {
    const input = tone(440, 48000, 2, 2);
    const whole = Float32Array.from(
      new MonoResampler(48000, 22050).push(input, 2),
    );
    const blocks = new MonoResampler(48000, 22050);
    const parts: number[] = [];
    for (let at = 0; at < input.length; at += 2 * 1021) {
      parts.push(...blocks.push(input.subarray(at, at + 2 * 1021), 2));
    }
    expect(Math.abs(whole.length - 44100)).toBeLessThanOrEqual(1);
    expect(parts.length).toBe(whole.length);
    parts.forEach((v, i) => expect(v).toBeCloseTo(whole[i], 5));
  });

  it('averages channels: opposite channels cancel', () => {
    const input = new Float32Array(2000);
    for (let i = 0; i < input.length; i += 2) {
      input[i] = 0.7;
      input[i + 1] = -0.7;
    }
    const out = new MonoResampler(22050, 22050).push(input, 2);
    expect(out.length).toBe(1000);
    expect(Math.max(...out.map(Math.abs))).toBe(0);
  });

  it('damps hiss that would fold down to the mids', () => {
    // 20 kHz would land at 2.05 kHz; the box filter leaves a sixth of it.
    const out = Float32Array.from(
      new MonoResampler(44100, 22050).push(tone(20000, 44100, 1), 1),
    );
    expect(rms(out)).toBeLessThan(0.5 / Math.SQRT2 / 6);
  });
});

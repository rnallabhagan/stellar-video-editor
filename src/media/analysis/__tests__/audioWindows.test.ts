import { AudioWindows } from '../audioWindows';

// Ported case for case from Android AudioWindowsTest.kt.

/** Kotlin's assertEquals(expected, actual, 1e-3): |difference| ≤ 0.001. */
function near(actual: number | undefined, expected: number): void {
  expect(Math.abs((actual ?? NaN) - expected)).toBeLessThanOrEqual(1e-3);
}

describe('audio windows (Android AudioWindowsTest)', () => {
  it('silence gives zero rms and peak', () => {
    const w = new AudioWindows(100, 0.5);
    w.addPcm16(new Int16Array(100), 1);
    w.finish();
    expect(w.times).toEqual([0, 0.5]);
    near(w.rms[0], 0);
    near(w.peak[1], 0);
  });

  it('a full-scale square wave has rms and peak of about 1', () => {
    const samples = Int16Array.from({ length: 50 }, (_, i) =>
      i % 2 === 0 ? 32767 : -32768,
    );
    const w = new AudioWindows(100, 0.5);
    w.addPcm16(samples, 1);
    near(w.rms[0], 1);
    near(w.peak[0], 1);
  });

  it('sine wave rms is peak divided by root 2', () => {
    const samples = Float32Array.from(
      { length: 1000 },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * i) / 50),
    );
    const w = new AudioWindows(1000, 1);
    w.addFloat(samples, 1);
    near(w.rms[0], 0.5 / Math.SQRT2);
    near(w.peak[0], 0.5);
  });

  it('stereo is downmixed by averaging channels', () => {
    // Left at half scale, right silent → mono at a quarter.
    const samples = Int16Array.from({ length: 20 }, (_, i) =>
      i % 2 === 0 ? 16384 : 0,
    );
    const w = new AudioWindows(10, 1);
    w.addPcm16(samples, 2);
    near(w.peak[0], 0.25);
  });

  it('a loud burst shows up only in its own window', () => {
    const quiet = new Int16Array(100);
    const loud = new Int16Array(100).fill(30000);
    const w = new AudioWindows(100, 1);
    w.addPcm16(quiet, 1);
    w.addPcm16(loud, 1);
    w.addPcm16(quiet, 1);
    near(w.peak[0], 0);
    near(w.peak[1], 30000 / 32768);
    near(w.peak[2], 0);
  });

  it('a tiny leftover is dropped but a quarter window is kept', () => {
    const w = new AudioWindows(100, 1);
    w.addPcm16(new Int16Array(110), 1);
    w.finish();
    expect(w.times).toHaveLength(1); // 10 leftover < 25 → dropped
    const w2 = new AudioWindows(100, 1);
    w2.addPcm16(new Int16Array(130), 1);
    w2.finish();
    expect(w2.times).toHaveLength(2); // 30 leftover ≥ 25 → kept
  });

  it('window times start at the given offset', () => {
    const w = new AudioWindows(10, 0.5, 2);
    w.addPcm16(new Int16Array(10), 1);
    expect(w.times).toEqual([2, 2.5]);
  });

  it('float and 16-bit input agree', () => {
    const ints = Int16Array.from({ length: 200 }, (_, i) =>
      Math.round(20000 * Math.sin(i / 7)),
    );
    const floats = Float32Array.from(ints, v => v / 32768);
    const a = new AudioWindows(100, 1);
    const b = new AudioWindows(100, 1);
    a.addPcm16(ints, 1);
    b.addFloat(floats, 1);
    expect(b.rms[0]).toBeCloseTo(a.rms[0], 6);
    expect(b.peak[1]).toBeCloseTo(a.peak[1], 6);
  });
});

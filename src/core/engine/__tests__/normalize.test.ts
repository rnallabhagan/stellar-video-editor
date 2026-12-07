import { makeNormalizer, NEUTRAL, normalizeWindows } from '../normalize';
import { median, percentile, topHalfMean } from '../stats';
import { buildWindows } from '../windows';
import { makeSignals } from '../__fixtures__/signals';

describe('stats', () => {
  it('percentile interpolates between ranks', () => {
    expect(percentile([0, 10], 50)).toBe(5);
    expect(percentile([0, 10, 20, 30, 40], 95)).toBeCloseTo(38);
  });

  it('median and topHalfMean', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(topHalfMean([1, 2, 3, 4])).toBe(3.5);
    expect(topHalfMean([])).toBeNull();
  });
});

describe('makeNormalizer', () => {
  const values = Array.from({ length: 21 }, (_, i) => i); // 0…20

  it('maps p10 → 0 and p95 → 1, clamped', () => {
    const n = makeNormalizer(values);
    expect(n(2)).toBeCloseTo(0); // p10 = 2
    expect(n(19)).toBeCloseTo(1); // p95 = 19
    expect(n(10.5)).toBeCloseTo(0.5);
    expect(n(-5)).toBe(0);
    expect(n(100)).toBe(1);
  });

  it('gives NEUTRAL to a flat, present signal', () => {
    const n = makeNormalizer([120, 120, 120]);
    expect(n(120)).toBe(NEUTRAL);
  });

  it('gives 0 to a flat signal at zero (absent: no faces, silence)', () => {
    const n = makeNormalizer([0, 0, 0]);
    expect(n(0)).toBe(0);
  });

  it('treats nearly-flat (< 2 % variation) as flat', () => {
    const n = makeNormalizer([500, 501, 502, 503]);
    expect(n(503)).toBe(NEUTRAL);
  });

  it('gives NEUTRAL to missing values and to all-missing signals', () => {
    expect(makeNormalizer(values)(null)).toBe(NEUTRAL);
    expect(makeNormalizer([null, null])(null)).toBe(NEUTRAL);
  });
});

describe('normalizeWindows', () => {
  it('puts the busiest window of a clip near 1 and calm ones at 0', () => {
    const s = makeSignals({
      durationSec: 20,
      motion: t => (t >= 10 && t < 13 ? 0.8 : 0.02),
    });
    const windows = normalizeWindows(buildWindows(s));
    const best = windows.reduce((a, b) => (b.motionN > a.motionN ? b : a));
    expect(best.motionN).toBeCloseTo(1);
    expect(best.startSec).toBeGreaterThanOrEqual(8);
    expect(best.startSec).toBeLessThanOrEqual(12);
    expect(windows[0].motionN).toBe(0);
  });

  it('a clip without faces scores 0 for face size everywhere', () => {
    const windows = normalizeWindows(buildWindows(makeSignals()));
    expect(windows.every(w => w.faceAreaN === 0)).toBe(true);
  });
});

import { lumaFrame, type LumaFrame } from '../luma';
import {
  FrameSpacing,
  HISTOGRAM_BINS,
  VisualTrack,
  blur,
  brightness,
  clipped,
  histogram,
  histogramDistance,
  motion,
  motionCentroid,
  round4,
} from '../visualSignals';

// Ported case for case from Android VisualSignalsTest.kt: the web must give
// the same numbers as the phone for the same pixels.

/** Every pixel the same brightness. */
const flat = (value: number, w = 8, h = 8): LumaFrame =>
  lumaFrame(w, h, new Uint8Array(w * h).fill(value));

/** Black/white checkerboard: maximum edges. */
const checkerboard = (w = 8, h = 8): LumaFrame =>
  lumaFrame(
    w,
    h,
    Uint8Array.from({ length: w * h }, (_, i) =>
      ((i % w) + Math.trunc(i / w)) % 2 === 0 ? 0 : 255,
    ),
  );

/** Black frame with one bright 2×2 square at (x, y). */
const spot = (x: number, y: number, w = 8, h = 4): LumaFrame =>
  lumaFrame(
    w,
    h,
    Uint8Array.from({ length: w * h }, (_, i) => {
      const px = i % w;
      const py = Math.trunc(i / w);
      return px >= x && px <= x + 1 && py >= y && py <= y + 1 ? 200 : 0;
    }),
  );

describe('visual signals (Android VisualSignalsTest)', () => {
  it('motion is 0 for identical frames and 1 for black to white', () => {
    expect(motion(flat(100), flat(100))).toBeCloseTo(0, 9);
    expect(motion(flat(0), flat(255))).toBeCloseTo(1, 9);
  });

  it('motion reads values above 127 as unsigned', () => {
    expect(motion(flat(100), flat(200))).toBeCloseTo(100 / 255, 9);
  });

  it('motion centroid sits where the picture changed', () => {
    const c = motionCentroid(flat(0, 8, 4), spot(6, 0), 0);
    expect(c.x).toBeCloseTo(7 / 8, 9);
    expect(c.y).toBeCloseTo(1 / 4, 9);
    // Changes under the noise threshold don't count.
    expect(motionCentroid(flat(50, 8, 4), flat(55, 8, 4), 0)).toEqual({
      x: -1,
      y: -1,
    });
  });

  it('motion centroid is given in the upright frame', () => {
    const c = motionCentroid(flat(0, 8, 4), spot(6, 0), 90);
    expect(c.x).toBeCloseTo(1 - 1 / 4, 9);
    expect(c.y).toBeCloseTo(7 / 8, 9);
  });

  it('blur is 0 for a flat frame and higher for sharp edges', () => {
    expect(blur(flat(128))).toBeCloseTo(0, 9);
    const gradient = lumaFrame(
      8,
      8,
      Uint8Array.from({ length: 64 }, (_, i) => (i % 8) * 10),
    );
    expect(blur(checkerboard())).toBeGreaterThan(blur(gradient));
  });

  it('brightness is the mean luma', () => {
    expect(brightness(flat(200))).toBeCloseTo(200, 9);
    expect(brightness(checkerboard())).toBeCloseTo(127.5, 9);
  });

  it('clipped counts crushed and blown pixels', () => {
    expect(clipped(checkerboard())).toBeCloseTo(1, 9);
    expect(clipped(flat(128))).toBeCloseTo(0, 9);
    expect(clipped(flat(250))).toBeCloseTo(1, 9);
  });

  it('histogram sums to 1 and puts a flat frame in one bin', () => {
    const hist = histogram(flat(255));
    expect(hist.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(hist[HISTOGRAM_BINS - 1]).toBeCloseTo(1, 9);
  });

  it('histogram distance is 0 for the same scene and 2 for opposite ones', () => {
    const dark = histogram(flat(0));
    const bright = histogram(flat(255));
    expect(histogramDistance(dark, dark)).toBeCloseTo(0, 9);
    expect(histogramDistance(dark, bright)).toBeCloseTo(2, 9);
  });

  it('motion rejects frames of different sizes', () => {
    expect(() => motion(flat(0, 8, 8), flat(0, 4, 4))).toThrow();
  });
});

describe('VisualTrack', () => {
  it('records every signal per frame and finds a scene cut', () => {
    const track = new VisualTrack(0);
    track.add(0, flat(10));
    track.add(0.5, flat(12));
    track.add(1, flat(240));
    expect(track.frameTimes).toEqual([0, 0.5, 1]);
    expect(track.motion[0]).toBe(0); // the first frame has nothing to compare
    expect(track.motionX[0]).toBe(-1);
    expect(track.sceneCuts).toEqual([1]); // dark → bright
    expect(track.brightness).toEqual([10, 12, 240]);
  });
});

describe('FrameSpacing (iOS rule)', () => {
  it('keeps one frame per interval of decoded time', () => {
    const spacing = new FrameSpacing(2);
    const kept = [0, 0.033, 0.4, 0.5, 0.52, 0.99, 1.0, 1.7].filter(t =>
      spacing.keep(t),
    );
    expect(kept).toEqual([0, 0.5, 1.0, 1.7]);
  });
});

describe('round4', () => {
  it('rounds to 4 decimals like the phone', () => {
    expect(round4([0.123456, -1, 2 / 3])).toEqual([0.1235, -1, 0.6667]);
  });
});

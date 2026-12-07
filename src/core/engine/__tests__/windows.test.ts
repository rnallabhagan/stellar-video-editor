import { buildWindows, windowStarts } from '../windows';
import { makeSignals } from '../__fixtures__/signals';

describe('windowStarts', () => {
  it('steps by the stride while a full window fits', () => {
    expect(windowStarts(6)).toEqual([0, 1, 2, 3]);
  });

  it('adds a final window ending at the clip end', () => {
    expect(windowStarts(6.5)).toEqual([0, 1, 2, 3, 3.5]);
  });

  it('gives one window for clips shorter than a window', () => {
    expect(windowStarts(2)).toEqual([0]);
    expect(windowStarts(3)).toEqual([0]);
  });

  it('gives none for a zero-length clip', () => {
    expect(windowStarts(0)).toEqual([]);
  });
});

describe('buildWindows', () => {
  it('aggregates each signal the way §9.1 says', () => {
    const s = makeSignals({
      durationSec: 3,
      // frames at 0, 1, 2
      motion: t => [0.1, 0.9, 0.5][t],
      blur: t => [100, 300, 200][t],
      brightness: t => [90, 120, 150][t],
      faceArea: t => [0, 0.2, 0.1][t],
      faceCount: t => [0, 2, 1][t],
      rms: t => (t === 1.5 ? 0.8 : 0.1),
    });
    const [w] = buildWindows(s);
    expect(w.motion).toBeCloseTo((0.9 + 0.5) / 2); // top half of 3 = 2 values
    expect(w.blur).toBe(200); // median
    expect(w.brightness).toBe(120); // mean
    expect(w.faceArea).toBe(0.2); // max
    expect(w.faceCount).toBe(2); // max
    expect(w.rms).toBe(0.8); // max
  });

  it('only counts samples inside each window', () => {
    const s = makeSignals({ durationSec: 10, motion: t => (t === 8 ? 1 : 0) });
    const windows = buildWindows(s);
    const at = (start: number) => windows.find(w => w.startSec === start)!;
    expect(at(0).motion).toBe(0);
    expect(at(6).motion).toBeGreaterThan(0); // [6, 9) contains t = 8
    expect(at(7).motion).toBeGreaterThan(0);
  });

  it('leaves audio null when the clip has no audio', () => {
    const [w] = buildWindows(makeSignals({ durationSec: 3, hasAudio: false }));
    expect(w.rms).toBeNull();
    expect(w.peak).toBeNull();
  });

  it('keeps scene cuts strictly inside the window', () => {
    const s = makeSignals({ durationSec: 6, sceneCuts: [2, 3, 5] });
    const first = buildWindows(s)[0]; // [0, 3)
    expect(first.sceneCuts).toEqual([2]);
  });

  it('includes a sample stamped exactly at the clip end in the last window', () => {
    const s = makeSignals({ durationSec: 3 });
    s.frameTimes = [0, 1.5, 3];
    s.motion = [0, 0, 1];
    s.blur = [1, 1, 1];
    s.brightness = [1, 1, 1];
    s.clipped = [0, 0, 0];
    const [w] = buildWindows(s);
    expect(w.motion).toBeGreaterThan(0);
  });
});

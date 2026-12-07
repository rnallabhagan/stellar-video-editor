import { flatRamp, rampTimeAt } from '../../engine/speed';
import {
  beatFractions,
  curveSamples,
  levelOf,
  nudgeSpeed,
  pointNear,
  speedAtLevel,
  speedText,
} from '../speedCurve';

describe('speed curve', () => {
  it('draws speeds on a log scale, 0.1× at the bottom and 4× at the top', () => {
    expect(levelOf(0.1)).toBeCloseTo(0);
    expect(levelOf(4)).toBeCloseTo(1);
    // 0.5× and 2× sit the same distance from 1×.
    expect(levelOf(1) - levelOf(0.5)).toBeCloseTo(levelOf(2) - levelOf(1));
    expect(speedAtLevel(levelOf(2.5))).toBeCloseTo(2.5);
    expect(speedAtLevel(-1)).toBeCloseTo(0.1);
  });

  it('rests on 1× when a drag comes close', () => {
    expect(speedAtLevel(levelOf(1.05))).toBe(1);
    expect(speedAtLevel(levelOf(1.2))).toBeCloseTo(1.2);
  });

  it('writes speeds like the design', () => {
    expect(speedText(0.3)).toBe('0.3×');
    expect(speedText(1)).toBe('1×');
    expect(speedText(3.24)).toBe('3.2×');
    expect(speedText(0.25)).toBe('0.3×');
  });

  it('↑ / ↓ change the speed ×1.1 per press, in range', () => {
    expect(nudgeSpeed(1, 1)).toBeCloseTo(1.1);
    expect(nudgeSpeed(1, -1)).toBeCloseTo(0.909, 3);
    expect(nudgeSpeed(4, 1)).toBe(4);
    expect(nudgeSpeed(0.1, -1)).toBe(0.1);
  });

  it('puts the beats where they fall in the footage', () => {
    // 4 s at 1×, 0.5 s beats: 7 inner beats, evenly spaced.
    const even = beatFractions(flatRamp(1), 4, 0.5);
    expect(even).toHaveLength(7);
    expect(even[0]).toBeCloseTo(0.125);
    // Slow in the middle: beats crowd there (less footage per beat).
    const dip = [
      { t: 0, speed: 1 },
      { t: 0.5, speed: 0.25 },
      { t: 1, speed: 1 },
    ];
    const slow = beatFractions(dip, 4, 0.5);
    expect(slow.length).toBeGreaterThan(even.length);
    expect(slow[slow.length - 1]).toBeLessThan(1);
    expect(rampTimeAt(dip, 4, slow[0])).toBeCloseTo(0.5, 3);
    expect(beatFractions(dip, 4, null)).toEqual([]);
  });

  it('samples the curve from end to end', () => {
    const s = curveSamples(flatRamp(2), 4);
    expect(s).toHaveLength(5);
    expect(s[0]).toEqual([0, 2]);
    expect(s[4][0]).toBe(1);
  });

  it('finds the point nearest a spot', () => {
    const pts = [
      { t: 0, speed: 1 },
      { t: 0.5, speed: 1 },
      { t: 1, speed: 1 },
    ];
    expect(pointNear(pts, 0.52, 0.05)).toBe(1);
    expect(pointNear(pts, 0.3, 0.05)).toBeNull();
  });
});

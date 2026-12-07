import type { TimelineClip } from 'stellar-core/types/timeline';
import {
  START_RAMP,
  addPoint,
  draftFor,
  firstPoint,
  nudgePoint,
  removePoint,
  speedOf,
} from '../speedDraft';

const clip = (extra: Partial<TimelineClip> = {}): TimelineClip => ({
  id: 'a',
  uri: 'media:1',
  inSec: 0,
  outSec: 4,
  reasons: [],
  score: 0,
  ...extra,
});

describe('Speed draft', () => {
  it('opens on the clip’s ramp, or its one speed', () => {
    expect(draftFor(clip()).mode).toBe('one');
    expect(draftFor(clip({ speed: 2 })).one).toBe(2);
    const ramp = [
      { t: 0, speed: 2 },
      { t: 1, speed: 0.5 },
    ];
    const d = draftFor(clip({ speedRamp: ramp }));
    expect(d.mode).toBe('ramp');
    expect(speedOf(d)).toEqual({ ramp });
    expect(speedOf({ ...d, mode: 'one', one: 3 })).toEqual({ speed: 3 });
  });

  it('selects the first inner point', () => {
    expect(firstPoint(START_RAMP)).toBe(1);
    expect(firstPoint(START_RAMP.slice(0, 2))).toBe(0);
  });

  it('↑ / ↓ make a point ×1.1 faster or slower, in place', () => {
    const up = nudgePoint(START_RAMP, 1, 1);
    expect(up[1].speed).toBeCloseTo(1.1);
    expect(up[1].t).toBe(0.5);
    expect(nudgePoint(START_RAMP, 9, 1)).toEqual(START_RAMP);
  });

  it('removes inner points only, selecting the one before', () => {
    expect(removePoint(START_RAMP, 0)).toBeNull();
    expect(removePoint(START_RAMP, 2)).toBeNull();
    expect(removePoint(START_RAMP, 1)).toEqual({
      points: [START_RAMP[0], START_RAMP[2]],
      selected: 0,
    });
  });

  it('adds on the curve, not on top of a point, at most 8', () => {
    const r = addPoint(START_RAMP, 0.25);
    expect(r).toEqual({ points: expect.any(Array), selected: 1 });
    expect(addPoint(START_RAMP, 0.51)).toBe('near');
    const full = Array.from({ length: 8 }, (_, i) => ({ t: i / 7, speed: 1 }));
    expect(addPoint(full, 0.3)).toBe('full');
  });
});

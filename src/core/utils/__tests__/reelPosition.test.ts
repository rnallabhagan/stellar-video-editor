import { clipRangeInEdit, editSecAt, playheadAt } from '../reelPosition';

// Lengths 2 s, 3 s, 1.5 s → edit 6.5 s; clip starts at 0, 2, 5.
const clips = [
  { inSec: 10, outSec: 12 },
  { inSec: 0, outSec: 3 },
  { inSec: 4, outSec: 5.5 },
];

describe('reelPosition', () => {
  it('finds the clip under an edit position', () => {
    expect(playheadAt(clips, 0)).toEqual({ index: 0, sec: 0 });
    expect(playheadAt(clips, 1.5)).toEqual({ index: 0, sec: 1.5 });
    expect(playheadAt(clips, 2)).toEqual({ index: 1, sec: 0 });
    expect(playheadAt(clips, 5.25)).toEqual({ index: 2, sec: 0.25 });
  });

  it('clamps before the start and past the end', () => {
    expect(playheadAt(clips, -1)).toEqual({ index: 0, sec: 0 });
    expect(playheadAt(clips, 99)).toEqual({ index: 2, sec: 1.5 });
    expect(playheadAt([], 3)).toEqual({ index: 0, sec: 0 });
  });

  it('round-trips with editSecAt', () => {
    for (const t of [0, 0.7, 2, 4.9, 5.1, 6.5]) {
      expect(editSecAt(clips, playheadAt(clips, t))).toBeCloseTo(t, 9);
    }
  });

  it('gives each clip its range in the edit', () => {
    expect(clipRangeInEdit(clips, 1)).toEqual({ startSec: 2, endSec: 5 });
    expect(clipRangeInEdit(clips, 2)).toEqual({ startSec: 5, endSec: 6.5 });
  });
});

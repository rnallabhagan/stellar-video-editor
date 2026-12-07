import {
  MATCH_GRID_H,
  MATCH_GRID_W,
  bestMatch,
  matchEdges,
  matchScore,
  matchTimes,
} from '../frameMatch';

const cells = MATCH_GRID_W * MATCH_GRID_H;
const flat = (v: number): number[] => new Array(cells * 3).fill(v);
/** A white box at column [x] on black. */
const box = (x: number): number[] => {
  const g = flat(0);
  for (let y = 3; y < 6; y++)
    for (let c = 0; c < 3; c++) g[(y * MATCH_GRID_W + x) * 3 + c] = 1;
  return g;
};

describe('match cut scoring', () => {
  it('scores the same frame 0 and a different one higher', () => {
    expect(matchScore(box(5), box(5))).toBe(0);
    expect(matchScore(box(5), box(6))).toBeGreaterThan(0);
    expect(matchScore(box(5), box(12))).toBeGreaterThan(0);
    expect(matchScore(flat(0), flat(1))).toBeCloseTo(1);
  });

  it('measures brightness steps right and down', () => {
    const e = matchEdges(box(5));
    // Left of the box: a step up to the right.
    expect(e[(4 * MATCH_GRID_W + 4) * 2]).toBeCloseTo(1);
    expect(matchEdges(flat(0.5)).every(v => v === 0)).toBe(true);
  });

  it('keeps the in-point when frames are nearly equal', () => {
    const c = [
      { sec: 1, score: 0.1 },
      { sec: 2, score: 0.101 },
      { sec: 3, score: 0.3 },
    ];
    expect(bestMatch(c, 2, 3)?.sec).toBe(2);
    expect(bestMatch([{ sec: 1, score: 0 }, ...c], 2, 3)?.sec).toBe(1);
    expect(bestMatch([], 0, 1)).toBeNull();
  });

  it('searches every 0.1 s', () => {
    expect(matchTimes(1, 1.3)).toEqual([1, 1.1, 1.2, 1.3]);
    expect(matchTimes(0, 1, 0)).toHaveLength(11);
  });
});

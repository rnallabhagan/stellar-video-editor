import { pickedRuns, poolFlags, poolScores } from '../scoreBars';

describe('poolScores / poolFlags', () => {
  it('keep short lists as they are', () => {
    expect(poolScores([0.1, 0.5], 4)).toEqual([0.1, 0.5]);
    expect(poolFlags([true, false], 4)).toEqual([true, false]);
  });

  it('keep each group’s peak and any pick', () => {
    expect(poolScores([0.1, 0.9, 0.2, 0.3], 2)).toEqual([0.9, 0.3]);
    expect(poolFlags([false, false, false, true], 2)).toEqual([false, true]);
  });
});

describe('pickedRuns', () => {
  it('is empty for no bars', () => {
    expect(pickedRuns([])).toEqual([]);
  });

  it('groups neighbouring bars with the same state', () => {
    expect(pickedRuns([false, true, true, false, true])).toEqual([
      { picked: false, from: 0, to: 1 },
      { picked: true, from: 1, to: 3 },
      { picked: false, from: 3, to: 4 },
      { picked: true, from: 4, to: 5 },
    ]);
  });
});

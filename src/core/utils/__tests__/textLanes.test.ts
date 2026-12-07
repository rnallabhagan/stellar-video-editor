import { laneCount, textLanes } from '../textLanes';

const s = (startSec: number, endSec: number) => ({ startSec, endSec });

describe('textLanes', () => {
  it('keeps texts that follow each other on one row', () => {
    expect(textLanes([s(0, 2), s(2, 4), s(5, 6)])).toEqual([0, 0, 0]);
  });

  it('stacks overlapping texts, reusing rows that are free', () => {
    expect(textLanes([s(0, 4), s(1, 3), s(3.5, 5)])).toEqual([0, 1, 1]);
  });

  it('works in time order whatever the list order', () => {
    expect(textLanes([s(5, 8), s(0, 6)])).toEqual([1, 0]);
  });

  it('caps the rows', () => {
    const rows = textLanes([s(0, 9), s(0, 9), s(0, 9), s(0, 9)], 3);
    expect(rows).toEqual([0, 1, 2, 2]);
    expect(laneCount(rows)).toBe(3);
    expect(laneCount([])).toBe(0);
  });
});

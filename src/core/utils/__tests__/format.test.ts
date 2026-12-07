import { formatDuration, formatStamp } from '../format';

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [8, '0:08'],
    [42.9, '0:42'],
    [75, '1:15'],
    [600, '10:00'],
    [3725, '1:02:05'],
    [-5, '0:00'],
    [Number.NaN, '0:00'],
  ])('%p → %p', (input, expected) => {
    expect(formatDuration(input)).toBe(expected);
  });
});

describe('formatStamp', () => {
  it.each([
    [0, '00:00.0'],
    [6, '00:06.0'],
    [10.8, '00:10.8'],
    [75.25, '01:15.3'],
    [59.96, '01:00.0'],
    [-1, '00:00.0'],
  ])('%p → %p', (sec, text) => {
    expect(formatStamp(sec)).toBe(text);
  });
});

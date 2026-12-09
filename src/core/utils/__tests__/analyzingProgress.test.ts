import {
  etaSeconds,
  overallProgress,
  pickedMask,
  stepStates,
} from '../analyzingProgress';

describe('overallProgress', () => {
  it('weights clips by length', () => {
    // 10 s done, 90 s clip half done → (10 + 45) / 100
    expect(overallProgress([10, 90], [1, 0.5])).toBeCloseTo(0.55);
  });
  it('is 1 when all clips are done', () => {
    expect(overallProgress([10, 20], [1, 1])).toBe(1);
  });
  it('treats unknown lengths as 1 s', () => {
    expect(overallProgress([0, 0], [1, 0])).toBeCloseTo(0.5);
  });
});

describe('eta', () => {
  it('waits until there is enough to go on', () => {
    expect(etaSeconds(1000, 0.5)).toBeNull();
    expect(etaSeconds(5000, 0.01)).toBeNull();
  });
  it('extrapolates the speed so far', () => {
    expect(etaSeconds(10_000, 0.25)).toBeCloseTo(30);
  });
});

describe('stepStates', () => {
  it('starts on the first step', () => {
    expect(stepStates(0)).toEqual([
      'current',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);
  });
  it('advances with progress', () => {
    expect(stepStates(0.6)).toEqual([
      'done',
      'done',
      'current',
      'pending',
      'pending',
    ]);
  });
  it('cuts to the beat once analysis is done', () => {
    expect(stepStates(1)).toEqual(['done', 'done', 'done', 'done', 'current']);
  });
});

describe('pickedMask', () => {
  it('marks windows overlapping a picked clip (touching is not overlapping)', () => {
    const windows = [0, 1, 2, 3, 4].map(s => ({ startSec: s, endSec: s + 3 }));
    // [3, 6) only touches the clip at 6 s; [4, 7) overlaps it.
    expect(pickedMask(windows, [{ inSec: 6, outSec: 8 }])).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
  });
});

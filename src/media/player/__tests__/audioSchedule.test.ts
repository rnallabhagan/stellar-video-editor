import { automationFor, sliceFor } from '../audioSchedule';

// A clip's sound: source 5–8 s heard from edit 2 s.
const piece = { fromSec: 5, toSec: 8, atSec: 2 };

describe('sliceFor: where a decoded buffer is heard', () => {
  it('a buffer inside the piece plays at its edit time', () => {
    // Playback from edit 0 s heard at context 10 s: source 6 s is edit 3 s.
    expect(sliceFor({ timestamp: 6, duration: 0.5 }, piece, 0, 10, 0)).toEqual({
      when: 13,
      offset: 0,
      duration: 0.5,
    });
  });

  it('cut to the piece: the part before its start and after its end are left out', () => {
    expect(
      sliceFor({ timestamp: 4.8, duration: 0.4 }, piece, 0, 10, 0),
    ).toMatchObject({ when: 12, duration: expect.closeTo(0.2, 9) });
    const end = sliceFor({ timestamp: 7.9, duration: 0.5 }, piece, 0, 10, 0);
    expect(end?.duration).toBeCloseTo(0.1, 9);
    expect(
      sliceFor({ timestamp: 8, duration: 0.5 }, piece, 0, 10, 0),
    ).toBeNull();
  });

  it('playing from the middle of a piece starts at that point of its sound', () => {
    // From edit 3.5 s = source 6.5 s, heard at context 20 s.
    const s = sliceFor({ timestamp: 6.4, duration: 0.2 }, piece, 3.5, 20, 0);
    expect(s?.when).toBeCloseTo(20, 9);
    expect(s?.offset).toBeCloseTo(0.1, 9);
    expect(s?.duration).toBeCloseTo(0.1, 9);
  });

  it('AAC priming (before 0 s) is never heard', () => {
    const music = { fromSec: 0, toSec: 30, atSec: 0 };
    const s = sliceFor(
      { timestamp: -0.0213, duration: 0.0213 * 2 },
      music,
      0,
      1,
      0,
    );
    expect(s?.offset).toBeCloseTo(0.0213, 9);
    expect(s?.when).toBeCloseTo(1, 9);
  });

  it('a buffer that arrives late skips what is already past', () => {
    const s = sliceFor({ timestamp: 6, duration: 0.5 }, piece, 0, 10, 13.2);
    expect(s?.when).toBeCloseTo(13.2, 9);
    expect(s?.offset).toBeCloseTo(0.2, 9);
    expect(s?.duration).toBeCloseTo(0.3, 9);
    expect(
      sliceFor({ timestamp: 6, duration: 0.5 }, piece, 0, 10, 14),
    ).toBeNull();
  });
});

describe('automationFor: a gain curve from a point on', () => {
  const curve = [
    { sec: 0, gain: 1 },
    { sec: 9, gain: 1 },
    { sec: 10, gain: 0 },
  ];
  it('from the start: the level, then a ramp to each point', () => {
    expect(automationFor(curve, 0)).toEqual([
      { kind: 'set', sec: 0, gain: 1 },
      { kind: 'ramp', sec: 9, gain: 1 },
      { kind: 'ramp', sec: 10, gain: 0 },
    ]);
  });
  it('from inside the fade: the level there, then down to silence', () => {
    expect(automationFor(curve, 9.5)).toEqual([
      { kind: 'set', sec: 9.5, gain: 0.5 },
      { kind: 'ramp', sec: 10, gain: 0 },
    ]);
  });
});

import { makeSignals } from '../__fixtures__/signals';
import { coarseAudio } from '../audio';

describe('coarseAudio', () => {
  it('merges 0.1 s windows into 0.5 s ones', () => {
    const s = makeSignals({ durationSec: 1 });
    const fine = {
      ...s,
      audioTimes: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
      rms: [0.1, 0.1, 0.1, 0.1, 0.1, 0, 0, 0, 0, 0.5],
      peak: [0.1, 0.9, 0.1, 0.1, 0.1, 0, 0, 0, 0, 0.6],
    };
    const c = coarseAudio(fine);
    expect(c.audioTimes).toEqual([0, 0.5]);
    expect(c.rms[0]).toBeCloseTo(0.1, 6);
    expect(c.rms[1]).toBeCloseTo(Math.sqrt(0.25 / 5), 6);
    expect(c.peak).toEqual([0.9, 0.6]);
  });

  it('leaves 0.5 s windows alone', () => {
    const s = makeSignals({ durationSec: 5 });
    expect(coarseAudio(s)).toBe(s);
  });
});

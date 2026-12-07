import { addBlock, emptySums, rmsOf } from '../waveform';

/** [sec] of a sine at [amp], [rate] samples a second. */
const tone = (sec: number, amp: number, rate: number): Float32Array =>
  Float32Array.from(
    { length: Math.round(sec * rate) },
    (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / rate),
  );

describe('waveform', () => {
  it('measures each bucket’s loudness (a sine’s RMS is its peak ÷ √2)', () => {
    const sums = emptySums(4); // 0–2 s in 0.5 s buckets
    addBlock(sums, [tone(1, 0.8, 8000)], 8000, 0, 0, 0.5);
    addBlock(sums, [tone(1, 0.2, 8000)], 8000, 1, 0, 0.5);
    const rms = rmsOf(sums);
    expect(rms[0]).toBeCloseTo(0.8 / Math.SQRT2, 2);
    expect(rms[1]).toBeCloseTo(0.8 / Math.SQRT2, 2);
    expect(rms[2]).toBeCloseTo(0.2 / Math.SQRT2, 2);
    expect(rms[3]).toBeCloseTo(0.2 / Math.SQRT2, 2);
  });

  it('starts at the music’s start point and stops at the edit’s end', () => {
    const sums = emptySums(2); // source 10–11 s
    addBlock(sums, [tone(12, 0.5, 1000)], 1000, 0, 10, 0.5);
    expect(sums.counts[0]).toBe(500);
    expect(sums.counts[1]).toBe(500);
  });

  it('mixes stereo to mono (opposite channels cancel)', () => {
    const left = tone(0.5, 0.5, 1000);
    const right = left.map(v => -v);
    const sums = emptySums(1);
    addBlock(sums, [left, right], 1000, 0, 0, 0.5);
    expect(rmsOf(sums)[0]).toBe(0);
  });

  it('a bucket with no sound is 0', () => {
    expect(rmsOf(emptySums(3))).toEqual([0, 0, 0]);
  });
});

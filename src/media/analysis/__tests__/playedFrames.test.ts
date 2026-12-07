import { playedFrames } from '../analyzeBlob';

// Real numbers from the AAC test file: 1024-frame samples at 44.1 kHz, the
// first one starting at −1024/44100 s (encoder priming), track end 1.5 s.
const RATE = 44100;
const FRAME = 1024 / RATE;

describe('playedFrames (AAC priming and end padding)', () => {
  it('drops the priming sample before 0 s', () => {
    expect(playedFrames(-FRAME, RATE, 1024, 1.5)).toBeNull();
  });

  it('keeps samples inside the track whole', () => {
    expect(playedFrames(0, RATE, 1024, 1.5)).toEqual({ first: 0, count: 1024 });
  });

  it('keeps only the part of a sample after 0 s', () => {
    expect(playedFrames(-0.01, RATE, 1024, 1.5)).toEqual({
      first: 441,
      count: 583,
    });
  });

  it('cuts the padding after the end', () => {
    // 1.5 s = 66150 frames: the 65th sample (from 65·1024 = 66560) is all padding,
    // the 64th (from 65536) keeps 66150 − 65536 = 614 frames.
    expect(playedFrames(64 * FRAME, RATE, 1024, 1.5)).toEqual({
      first: 0,
      count: 614,
    });
    expect(playedFrames(65 * FRAME, RATE, 1024, 1.5)).toBeNull();
  });
});

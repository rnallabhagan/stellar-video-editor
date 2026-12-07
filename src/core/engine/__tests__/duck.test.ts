import { makeSignals } from '../__fixtures__/signals';
import { duckEnvelope, speechSpans, withDucking } from '../duck';
import type { Timeline, TimelineClip } from '../../types/timeline';

const clip = (o: Partial<TimelineClip> = {}): TimelineClip => ({
  id: 'a',
  uri: 'a',
  inSec: 0,
  outSec: 10,
  reasons: [],
  score: 0,
  ...o,
});

/** 0.5 s windows: talking (−20 dB) inside [from, to), quiet elsewhere. */
const talk = (uri: string, from: number, to: number) =>
  makeSignals({
    uri,
    durationSec: 20,
    rms: t => (t >= from && t < to ? 0.1 : 0.001),
  });

describe('speechSpans', () => {
  it('maps talking into edit time, across clips', () => {
    const spans = speechSpans(
      {
        keepOriginalAudio: true,
        clips: [
          clip({ outSec: 4 }),
          clip({ id: 'b', uri: 'b', inSec: 5, outSec: 9 }),
        ],
      },
      [talk('a', 1, 2), talk('b', 6, 7)],
    );
    expect(spans).toEqual([
      { a: 1, b: 2 },
      { a: 5, b: 6 },
    ]);
  });

  it('merges short gaps and ignores muted, silent or dropped sound', () => {
    const s = makeSignals({
      uri: 'a',
      durationSec: 10,
      rms: t => (t < 2 || (t >= 2.5 && t < 4) ? 0.1 : 0.001),
    });
    expect(
      speechSpans({ keepOriginalAudio: true, clips: [clip()] }, [s]),
    ).toEqual([{ a: 0, b: 4 }]);
    expect(
      speechSpans({ keepOriginalAudio: true, clips: [clip({ volume: 0 })] }, [
        s,
      ]),
    ).toEqual([]);
    expect(
      speechSpans({ keepOriginalAudio: false, clips: [clip()] }, [s]),
    ).toEqual([]);
  });
});

describe('duckEnvelope', () => {
  it('ramps down before a line and back up after it', () => {
    const env = duckEnvelope({ keepOriginalAudio: true, clips: [clip()] }, [
      talk('a', 3, 5),
    ]);
    expect(env).toEqual([
      { sec: 2.7, gain: 1 },
      { sec: 3, gain: 0.25 },
      { sec: 5, gain: 0.25 },
      { sec: 5.3, gain: 1 },
    ]);
  });

  it('starts ducked when the edit opens on talking', () => {
    const env = duckEnvelope({ keepOriginalAudio: true, clips: [clip()] }, [
      talk('a', 0, 2),
    ]);
    expect(env[0]).toEqual({ sec: 0, gain: 0.25 });
  });

  it('is empty with no speech', () => {
    expect(
      duckEnvelope({ keepOriginalAudio: true, clips: [clip()] }, [
        talk('a', 50, 60),
      ]),
    ).toEqual([]);
  });
});

describe('withDucking', () => {
  const base = {
    version: 2,
    clips: [clip()],
    music: { trackId: 't', uri: 'm', startSec: 0, gainDb: 0 },
    keepOriginalAudio: true,
  } as unknown as Timeline;

  it('only when asked and the music is on', () => {
    const sig = [talk('a', 3, 5)];
    expect(withDucking(base, sig)).toBe(base);
    const on = { ...base, music: { ...base.music, duck: true } };
    expect(withDucking(on, sig).music.envelope).toHaveLength(4);
    const off = { ...on, music: { ...on.music, off: true } };
    expect(withDucking(off, sig)).toBe(off);
  });
});

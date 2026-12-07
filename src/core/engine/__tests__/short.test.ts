import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { buildTimeline } from '../buildTimeline';
import { keptRanges, maskSignals, shortSignals, slideIntoKept } from '../short';
import type { TimelineClip } from '../../types/timeline';

const clip = (uri: string, inSec: number, outSec: number): TimelineClip => ({
  id: `${uri}${inSec}`,
  uri,
  inSec,
  outSec,
  reasons: [],
  score: 0,
});

describe('short from a long edit', () => {
  it('merges the ranges the edit keeps', () => {
    expect(
      keptRanges([clip('a', 10, 20), clip('b', 0, 5), clip('a', 0, 10.0)], 'a'),
    ).toEqual([{ inSec: 0, outSec: 20 }]);
  });

  it('masks everything outside them', () => {
    const s = makeSignals({ durationSec: 10, motion: () => 0.3 });
    const m = maskSignals(s, [{ inSec: 2, outSec: 4 }]);
    expect(m.motion.slice(0, 5)).toEqual([0, 0, 0.3, 0.3, 0]);
    expect(m.rms[0]).toBe(0);
    expect(m.rms[5]).toBe(s.rms[5]);
  });

  it('never picks a highlight from footage the long edit cut', () => {
    // A loud, busy moment at 40–50 s that the long edit removed.
    const s = makeSignals({
      uri: 'a',
      durationSec: 90,
      motion: t => (t >= 40 && t < 50 ? 0.5 : 0.05 + 0.02 * Math.sin(t)),
      rms: t => (t >= 40 && t < 50 ? 0.8 : 0.1 + 0.05 * Math.sin(t / 3)),
    });
    const edit = [clip('a', 0, 40), clip('a', 50, 90)];
    const { timeline } = buildTimeline({
      clips: shortSignals(edit, [s]),
      preset: 'people',
      targetDurationSec: 15,
      track: makeTrack(),
    });
    expect(timeline.clips.length).toBeGreaterThan(0);
    const clips = slideIntoKept(timeline.clips, edit);
    clips.forEach(c => {
      expect(c.outSec <= 40 + 1e-6 || c.inSec >= 50 - 1e-6).toBe(true);
    });
  });
});

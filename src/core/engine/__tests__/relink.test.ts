import type { TimelineClip } from '../../types/timeline';
import { missingSources, relinkClips } from '../relink';

const clip = (uri: string, inSec: number, outSec: number): TimelineClip => ({
  id: `${uri}-${inSec}`,
  uri,
  inSec,
  outSec,
  reasons: [],
  score: 0.5,
});

describe('relinkClips', () => {
  it('points every clip of the lost video at the new one', () => {
    const clips = [clip('a', 2, 5), clip('b', 0, 3), clip('a', 10, 12)];
    const next = relinkClips(clips, 'a', 'a2', 60);
    expect(next.map(c => c.uri)).toEqual(['a2', 'b', 'a2']);
    expect(next[0]).toMatchObject({
      inSec: 2,
      outSec: 5,
      sourceDurationSec: 60,
    });
    expect(next[1]).toBe(clips[1]);
  });

  it('slides a clip back inside a shorter video and keeps its length', () => {
    const [c] = relinkClips([clip('a', 8, 11)], 'a', 'a2', 9);
    expect(c.inSec).toBe(6);
    expect(c.outSec).toBe(9);
  });

  it('only shortens a clip when the video is shorter than it', () => {
    const [c] = relinkClips([clip('a', 1, 5)], 'a', 'a2', 2.5);
    expect(c.inSec).toBe(0);
    expect(c.outSec).toBe(2.5);
  });
});

describe('missingSources', () => {
  it('lists the sources that could not be reached', () => {
    expect(missingSources(['a', 'b', 'c'], [true, false, false])).toEqual([
      'b',
      'c',
    ]);
    expect(missingSources(['a'], [true])).toEqual([]);
  });
});

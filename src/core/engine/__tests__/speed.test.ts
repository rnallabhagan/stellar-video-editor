import { makeTrack } from '../__fixtures__/tracks';
import { splitClip } from '../clipTools';
import {
  editGrid,
  editLengthSec,
  editSecOf,
  relayout,
  trimClip,
} from '../edit';
import type { TimelineClip } from '../../types/timeline';
import { playheadAt } from '../../utils/reelPosition';

// Phase 14 groundwork: a clip's speed changes how much footage its beats
// cover, never where the cuts land. 120 BPM: a beat every 0.5 s.
const grid = editGrid(makeTrack(120, 120), 0);
const clip = (
  id: string,
  inSec: number,
  beats: number,
  speed?: number,
): TimelineClip => ({
  id,
  uri: `content://v/${id}`,
  inSec,
  outSec: inSec + beats * 0.5 * (speed ?? 1),
  reasons: [],
  score: 0.5,
  beatCount: beats,
  sourceDurationSec: 20,
  ...(speed ? { speed } : {}),
});

describe('speed in the edit engine', () => {
  it('lays a 2× clip over twice the footage, same beats in the edit', () => {
    const [a, b] = relayout([clip('a', 2, 4, 2), clip('b', 1, 4)], grid);
    expect(a).toMatchObject({ inSec: 2, outSec: 6, beatCount: 4 });
    expect(editSecOf(a)).toBeCloseTo(2);
    expect(b).toMatchObject({ inSec: 1, outSec: 3 });
    expect(editLengthSec([a, b])).toBeCloseTo(4);
  });

  it('keeps a slowed clip inside its source', () => {
    const [a] = relayout([clip('a', 19.5, 4, 0.5)], grid);
    expect(a.outSec).toBeLessThanOrEqual(20);
    expect(a.outSec - a.inSec).toBeCloseTo(1);
  });

  it('trims in edit beats', () => {
    const next = trimClip([clip('a', 2, 4, 2)], grid, 0, 'end', 2);
    expect(next![0]).toMatchObject({ inSec: 2, outSec: 8, beatCount: 6 });
  });

  it('splits at edit time', () => {
    const next = splitClip([clip('a', 2, 4, 2)], grid, 0, 1, 'a2');
    expect(next!.map(c => [c.inSec, c.outSec])).toEqual([
      [2, 4],
      [4, 6],
    ]);
  });

  it('maps edit time to the clip under the playhead', () => {
    expect(playheadAt([clip('a', 0, 4, 2), clip('b', 0, 4)], 2.5)).toEqual({
      index: 1,
      sec: 0.5,
    });
  });
});

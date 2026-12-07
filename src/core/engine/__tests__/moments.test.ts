import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { editGrid, editLengthSec } from '../edit';
import {
  addPartAt,
  chipsOf,
  dropMoment,
  findSpares,
  insertIndex,
  keepSpare,
  SPARES_PER_VIDEO,
  trimSpares,
} from '../moments';
import { PRESETS } from '../presets';
import type { TimelineClip } from '../../types/timeline';

// 120 BPM: a beat every 0.5 s.
const grid = editGrid(makeTrack(120, 120), 0);

const clip = (
  id: string,
  uri: string,
  inSec: number,
  beats = 4,
): TimelineClip => ({
  id,
  uri,
  inSec,
  outSec: inSec + beats * 0.5,
  reasons: [],
  score: 0.5,
  beatCount: beats,
  sourceDurationSec: 40,
});

// Loud moments at ~5, ~18 and ~30 s; the edit uses the one at 5 s.
const loud = (t: number): boolean =>
  [5, 18, 30].some(p => Math.abs(t - p) < 1.5);
const a = makeSignals({
  uri: 'content://v/a',
  durationSec: 40,
  rms: t => (loud(t) ? 0.9 : 0.05),
  peak: t => (loud(t) ? 1 : 0.1),
  motion: t => 0.05 + 0.01 * Math.sin(t),
});
const edit = [clip('a1', 'content://v/a', 4), clip('b1', 'content://v/b', 2)];

describe('findSpares', () => {
  it('finds the best windows the edit left out, beat-long, never overlapping', () => {
    const spares = findSpares(edit, [a], PRESETS.action, grid);
    expect(spares.length).toBeGreaterThan(0);
    expect(spares.length).toBeLessThanOrEqual(SPARES_PER_VIDEO);
    for (const s of spares) {
      expect(s.uri).toBe('content://v/a');
      expect(s.dropped).toBe(false);
      // Not over the moment in the edit (4–6 s).
      expect(s.outSec <= 4 || s.inSec >= 6).toBe(true);
      // Whole beats.
      const beats = (s.outSec - s.inSec) / 0.5;
      expect(Math.abs(beats - Math.round(beats))).toBeLessThan(1e-6);
    }
    // In order along the video, not overlapping each other.
    for (let i = 1; i < spares.length; i++) {
      expect(spares[i].inSec).toBeGreaterThanOrEqual(spares[i - 1].outSec);
    }
    // The best two are near the loud parts.
    expect(
      findSpares(edit, [a], PRESETS.action, grid, [], 2).every(s =>
        [18, 30].some(p => s.inSec < p + 1.5 && s.outSec > p - 1.5),
      ),
    ).toBe(true);
  });

  it('skips spans already taken', () => {
    const first = findSpares(edit, [a], PRESETS.action, grid, [], 1)[0];
    const second = findSpares(
      edit,
      [a],
      PRESETS.action,
      grid,
      [{ ...first }],
      1,
    )[0];
    expect(second).toBeDefined();
    expect(second.outSec <= first.inSec || second.inSec >= first.outSec).toBe(
      true,
    );
  });
});

describe('keep / drop', () => {
  it('Keep puts a spare in after the earlier moment of its video, cuts on beats', () => {
    const [spare] = findSpares(edit, [a], PRESETS.action, grid, [], 1);
    const kept = keepSpare(edit, grid, spare, [
      'content://v/a',
      'content://v/b',
    ]);
    expect(kept.clips).toHaveLength(3);
    expect(kept.index).toBe(1);
    expect(kept.clips[1]).toMatchObject({ id: spare.id, origin: 'user' });
    expect((editLengthSec(kept.clips) / 0.5) % 1).toBeCloseTo(0);
  });

  it('Drop takes a moment out and gives it back as a spare; the last one stays', () => {
    const dropped = dropMoment(edit, grid, 0);
    expect(dropped?.clips.map(c => c.id)).toEqual(['b1']);
    expect(dropped?.spare).toMatchObject({ id: 'a1', inSec: 4, dropped: true });
    expect(dropMoment([edit[0]], grid, 0)).toBeNull();
    // Kept again: back before the other video's moment (pick order).
    if (!dropped) return;
    const back = keepSpare(dropped.clips, grid, dropped.spare, [
      'content://v/a',
      'content://v/b',
    ]);
    expect(back.clips.map(c => c.id)).toEqual(['a1', 'b1']);
  });

  it('insertIndex orders by in-point within a video', () => {
    const two = [clip('x', 'u', 2), clip('y', 'u', 10), clip('z', 'w', 0)];
    expect(insertIndex(two, { uri: 'u', inSec: 0, outSec: 1 }, [])).toBe(0);
    expect(insertIndex(two, { uri: 'u', inSec: 5, outSec: 6 }, [])).toBe(1);
    expect(insertIndex(two, { uri: 'u', inSec: 20, outSec: 21 }, [])).toBe(2);
  });
});

it('chipsOf merges like reasons in a fixed order', () => {
  expect(chipsOf(['cheer_peak', 'motion_spike', 'loud', 'smiles'])).toEqual([
    'motion',
    'audio',
    'faces',
  ]);
});

describe('addPartAt', () => {
  const two = [
    clip('a1', 'content://v/a', 4),
    clip('b1', 'content://v/b', 2),
    clip('a2', 'content://v/a', 20),
  ];
  const order = ['content://v/a', 'content://v/b'];

  it('adds one beat at the spot, in filming order, as yours', () => {
    const r = addPartAt(two, grid, 'content://v/a', 10, 40, order, true);
    expect(r).not.toBeNull();
    const added = r!.clips[r!.index];
    expect(r!.index).toBe(1);
    expect(added.inSec).toBe(10);
    expect(added.outSec).toBeCloseTo(10.5);
    expect(added.origin).toBe('user');
    expect(r!.clips).toHaveLength(4);
  });

  it('is about 2 s with Cut on the beat off', () => {
    const free = Array.from({ length: 400 }, (_, i) => i / 10);
    const r = addPartAt(two, free, 'content://v/a', 10, 40, order, false);
    const added = r!.clips[r!.index];
    expect(added.outSec - added.inSec).toBeCloseTo(2);
  });

  it('pulls back from the next part and the video end', () => {
    const free = Array.from({ length: 400 }, (_, i) => i / 10);
    const near = addPartAt(two, free, 'content://v/a', 19, 40, order, false)!;
    expect(near.clips[near.index].inSec).toBeCloseTo(18);
    expect(near.clips[near.index].outSec).toBeCloseTo(20);
    const end = addPartAt(two, free, 'content://v/a', 39.5, 40, order, false)!;
    expect(end.clips[end.index].outSec).toBeCloseTo(40);
  });

  it('shortens to fit a small gap, and refuses inside a part or no room', () => {
    const free = Array.from({ length: 400 }, (_, i) => i / 10);
    const tight = [
      clip('a1', 'content://v/a', 4),
      clip('a2', 'content://v/a', 7),
    ];
    // Gap 6–7 s: one second fits.
    const r = addPartAt(tight, free, 'content://v/a', 6.2, 40, order, false)!;
    expect(r.clips[r.index].inSec).toBeCloseTo(6);
    expect(r.clips[r.index].outSec).toBeCloseTo(7);
    expect(
      addPartAt(two, grid, 'content://v/a', 5, 40, order, true),
    ).toBeNull();
    const shut = [
      clip('a1', 'content://v/a', 4),
      clip('a2', 'content://v/a', 6),
    ];
    // Back to back: no gap at the seam.
    expect(
      addPartAt(shut, grid, 'content://v/a', 6, 40, order, true),
    ).toBeNull();
    expect(
      addPartAt(shut, free, 'content://v/a', 41, 40, order, false),
    ).toBeNull();
  });
});

describe('trimSpares', () => {
  it('keeps a deleted part dashed until something covers it, within the cap', () => {
    const dropped = dropMoment(edit, grid, 0)!;
    const spares = trimSpares(dropped.clips, a, PRESETS.action, grid, [
      dropped.spare,
    ]);
    expect(spares.some(s => s.id === 'a1')).toBe(true);
    expect(spares.length).toBeLessThanOrEqual(SPARES_PER_VIDEO);
    // Back in the edit: no longer a spare.
    expect(
      trimSpares(edit, a, PRESETS.action, grid, [dropped.spare]).some(
        s => s.id === 'a1',
      ),
    ).toBe(false);
    // No analysis: only the deleted ones.
    expect(
      trimSpares(dropped.clips, undefined, PRESETS.action, grid, [
        dropped.spare,
      ]),
    ).toHaveLength(1);
  });
});

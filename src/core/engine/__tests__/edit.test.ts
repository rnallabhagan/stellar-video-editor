import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import {
  addHighlight,
  editGrid,
  editLengthSec,
  needsRenderedPreview,
  moveClip,
  otherMoment,
  relayout,
  removeClip,
  retime,
  setAllTransitions,
  setMatchCut,
  setTransitionOut,
  slideClip,
  spanSec,
  trimClip,
} from '../edit';
import { PRESETS } from '../presets';
import type { TimelineClip } from '../../types/timeline';

// 120 BPM: a beat every 0.5 s.
const grid = editGrid(makeTrack(120, 120), 0);

const clip = (
  id: string,
  inSec: number,
  beats = 4,
  sourceDurationSec = 20,
): TimelineClip => ({
  id,
  uri: `content://v/${id}`,
  inSec,
  outSec: inSec + beats * 0.5,
  reasons: [],
  score: 0.5,
  beatCount: beats,
  sourceDurationSec,
});

const three = [clip('a', 5), clip('b', 8), clip('c', 2)];

/** Every cut lands on a beat of the grid. */
function expectOnBeats(clips: readonly TimelineClip[]): void {
  let t = 0;
  for (const c of clips) {
    t += c.outSec - c.inSec;
    expect(Math.abs(t / 0.5 - Math.round(t / 0.5))).toBeLessThan(1e-6);
  }
}

describe('trimClip', () => {
  it('end +2 beats lengthens the clip and keeps its in-point', () => {
    const next = trimClip(three, grid, 1, 'end', 2);
    expect(next?.[1]).toMatchObject({ inSec: 8, outSec: 11, beatCount: 6 });
    expect(next && editLengthSec(next)).toBeCloseTo(7);
    expectOnBeats(next ?? []);
  });

  it('start −1 beat shortens from the left and keeps the out-point', () => {
    const next = trimClip(three, grid, 0, 'start', -1);
    expect(next?.[0]).toMatchObject({ inSec: 5.5, outSec: 7, beatCount: 3 });
  });

  it('start +1 beat reaches earlier into the source', () => {
    const next = trimClip(three, grid, 0, 'start', 1);
    expect(next?.[0]).toMatchObject({ inSec: 4.5, outSec: 7 });
  });

  it('refuses to go below 1 s', () => {
    expect(trimClip(three, grid, 0, 'end', -3)).toBeNull(); // 0.5 s
    expect(trimClip(three, grid, 0, 'end', -2)).not.toBeNull(); // 1 s
  });

  it('refuses to run past the source', () => {
    expect(trimClip([clip('a', 0)], grid, 0, 'start', 1)).toBeNull();
    expect(trimClip([clip('a', 17, 4, 20)], grid, 0, 'end', 4)).toBeNull();
  });

  it('refuses to grow into another moment of the same video', () => {
    const twins = [
      { ...clip('a', 0), uri: 'same' },
      { ...clip('b', 2.5), uri: 'same' },
    ];
    expect(trimClip(twins, grid, 0, 'end', 2)).toBeNull();
  });
});

describe('removeClip / moveClip', () => {
  it('removes and closes the gap on the grid', () => {
    const next = removeClip(three, grid, 1);
    expect(next?.map(c => c.id)).toEqual(['a', 'c']);
    expect(next && editLengthSec(next)).toBeCloseTo(4);
  });

  it('never removes the last clip', () => {
    expect(removeClip([clip('a', 0)], grid, 0)).toBeNull();
  });

  it('moves a clip and keeps in-points', () => {
    const next = moveClip(three, grid, 2, 0);
    expect(next?.map(c => c.id)).toEqual(['c', 'a', 'b']);
    expect(next?.[0].inSec).toBe(2);
    expectOnBeats(next ?? []);
  });

  it('ignores a move to the same place', () => {
    expect(moveClip(three, grid, 1, 1)).toBeNull();
  });
});

describe('relayout', () => {
  it('shifts a clip that would run past its source', () => {
    const [c] = relayout([{ ...clip('a', 19), outSec: 21 }], grid);
    expect(c).toMatchObject({ inSec: 18, outSec: 20 });
  });
});

describe('otherMoment', () => {
  // Two loud moments: ~5 s and ~25 s. The edit uses the one at 5 s.
  const signals = makeSignals({
    uri: 'content://v/a',
    durationSec: 40,
    rms: t => (Math.abs(t - 5) < 1.5 || Math.abs(t - 25) < 1.5 ? 0.9 : 0.05),
    peak: t => (Math.abs(t - 5) < 1.5 || Math.abs(t - 25) < 1.5 ? 1 : 0.1),
    motion: t => 0.05 + 0.01 * Math.sin(t),
  });
  const edit = [{ ...clip('a', 4, 4, 40) }, clip('b', 8)];

  it('swaps to the next-best moment of the same video', () => {
    const next = otherMoment(edit, grid, 0, signals, PRESETS.action);
    const c = next?.[0];
    expect(c?.uri).toBe('content://v/a');
    expect(c && c.inSec > 20 && c.outSec < 28).toBe(true);
    expect(c && c.outSec - c.inSec).toBeCloseTo(2); // same beat length
  });

  it('skips moments already tried', () => {
    const first = otherMoment(edit, grid, 0, signals, PRESETS.action);
    const tried = [
      { inSec: first?.[0].inSec ?? 0, outSec: first?.[0].outSec ?? 0 },
    ];
    const second = otherMoment(edit, grid, 0, signals, PRESETS.action, tried);
    expect(second?.[0].inSec).not.toBe(first?.[0].inSec);
  });

  it('needs the signals of that video', () => {
    expect(otherMoment(edit, grid, 1, signals, PRESETS.action)).toBeNull();
  });
});

describe('retime', () => {
  // 100 BPM: a beat every 0.6 s.
  const slower = editGrid(makeTrack(100, 120), 0);

  it('re-cuts every clip onto the new grid, keeping in-points', () => {
    const next = retime(three, slower);
    expect(next.map(c => c.inSec)).toEqual([5, 8, 2]);
    // 2 s at 0.6 s/beat → 3 beats (1.8 s).
    expect(next.map(c => c.beatCount)).toEqual([3, 3, 3]);
    for (const c of next) expect(c.outSec - c.inSec).toBeCloseTo(1.8, 3);
  });

  it('keeps cuts on beats of the new track', () => {
    let t = 0;
    for (const c of retime(three, slower)) {
      t += c.outSec - c.inSec;
      const beats = t / 0.6;
      expect(Math.abs(beats - Math.round(beats))).toBeLessThan(1e-3);
    }
  });

  it('never makes a clip shorter than one beat', () => {
    const tiny = [{ ...clip('a', 1), outSec: 1.1, beatCount: undefined }];
    expect(retime(tiny, slower)[0].beatCount).toBe(1);
  });
});

describe('addHighlight', () => {
  // a: 5–7 s of a 20 s source; the first unused stretch is 0–5 s.
  it('adds a user moment from the first unused stretch, after the clip', () => {
    const next = addHighlight(three, grid, 0, 3);
    expect(next).not.toBeNull();
    const added = next![1];
    expect(added.uri).toBe(three[0].uri);
    expect(added.origin).toBe('user');
    expect(added.inSec).toBe(0);
    expect(added.beatCount).toBe(6); // 3 s at 0.5 s/beat
    expect(next).toHaveLength(4);
    expectOnBeats(next!);
  });

  it('fits the gap when it is shorter than the target', () => {
    const tight = [clip('a', 1.5)]; // unused: 0–1.5 s
    const added = addHighlight(tight, grid, 0, 3)![1];
    expect(added.inSec).toBe(0);
    expect(added.beatCount).toBe(3); // 1.5 s
  });

  it('returns null when the source has no unused second left', () => {
    const full = [{ ...clip('a', 0, 4, 2) }]; // 0–2 s of a 2 s source
    expect(addHighlight(full, grid, 0, 3)).toBeNull();
  });

  it('never overlaps a moment already used from the same source', () => {
    const next = addHighlight(three, grid, 0, 3)!;
    const same = next.filter(c => c.uri === three[0].uri);
    const [x, y] = same.sort((p, q) => p.inSec - q.inSec);
    expect(x.outSec).toBeLessThanOrEqual(y.inSec + 1e-6);
  });
});

describe('trimClip near another highlight of the same video', () => {
  const twin = (id: string, inSec: number): TimelineClip => ({
    ...clip(id, inSec),
    uri: 'content://v/same',
  });

  it('stops before growing into it', () => {
    const clips = [twin('a', 0), twin('b', 2.5)]; // a: 0–2, b: 2.5–4.5
    expect(trimClip(clips, grid, 0, 'end', 1)).not.toBeNull(); // → 2.5
    const touching = trimClip(clips, grid, 0, 'end', 1)!;
    expect(trimClip(touching, grid, 0, 'end', 1)).toBeNull();
  });

  it('still allows shortening', () => {
    const clips = [twin('a', 0), twin('b', 2)];
    expect(trimClip(clips, grid, 0, 'end', -1)).not.toBeNull();
  });
});

describe('slideClip', () => {
  const twin = (id: string, inSec: number): TimelineClip => ({
    ...clip(id, inSec),
    uri: 'content://v/same',
  });

  it('moves the moment and keeps its length and the cuts', () => {
    const next = slideClip(three, grid, 0, 1.23)!;
    expect(next[0].inSec).toBe(6.2);
    expect(next[0].outSec - next[0].inSec).toBeCloseTo(2, 6);
    expect(next.map(c => c.beatCount)).toEqual([4, 4, 4]);
    expectOnBeats(next);
  });

  it('stops at the ends of the video', () => {
    expect(slideClip(three, grid, 0, -99)![0].inSec).toBe(0);
    expect(slideClip(three, grid, 0, 99)![0].outSec).toBe(20);
  });

  it('stops at another highlight of the same video', () => {
    const clips = [twin('a', 0), twin('b', 5)]; // a: 0–2, b: 5–7
    expect(slideClip(clips, grid, 0, 10)![0].outSec).toBe(5);
    expect(slideClip(clips, grid, 1, -10)![1].inSec).toBe(2);
  });

  it('returns null when it cannot move', () => {
    const clips = [twin('a', 0), twin('b', 2)]; // touching
    expect(slideClip(clips, grid, 0, 1)).toBeNull();
    expect(slideClip(three, grid, 0, 0.01)).toBeNull();
  });
});

describe('setTransitionOut', () => {
  it('adds a dip whose seconds follow its beats, and keeps cuts on beats', () => {
    const out = setTransitionOut(three, grid, 0, { type: 'dip', beats: 2 });
    expect(out[0].transitionOut).toEqual({
      type: 'dip',
      beats: 2,
      durationSec: 1,
    });
    expect(out.map(c => [c.inSec, c.outSec])).toEqual(
      three.map(c => [c.inSec, c.outSec]),
    );
    expectOnBeats(out);
  });

  it('a cut removes the transition', () => {
    const dipped = setTransitionOut(three, grid, 1, { type: 'dip', beats: 1 });
    const cut = setTransitionOut(dipped, grid, 1, { type: 'cut', beats: 0 });
    expect(cut[1].transitionOut).toBeUndefined();
  });

  it('ignores the last clip (nothing to transition into)', () => {
    expect(setTransitionOut(three, grid, 2, { type: 'dip', beats: 1 })).toEqual(
      three,
    );
  });

  it('re-times the dip when the music changes', () => {
    const dipped = setTransitionOut(three, grid, 0, { type: 'dip', beats: 2 });
    const slower = editGrid(makeTrack(60, 120), 0); // a beat every 1 s
    expect(retime(dipped, slower)[0].transitionOut?.durationSec).toBe(2);
  });

  it('travels with its clip when clips move', () => {
    const dipped = setTransitionOut(three, grid, 0, { type: 'dip', beats: 1 });
    const moved = moveClip(dipped, grid, 0, 1);
    expect(moved?.find(c => c.id === 'a')?.transitionOut?.type).toBe('dip');
  });
});

describe('transition lengths', () => {
  it('half a beat falls between two grid beats', () => {
    expect(spanSec(grid, 3, 0.5)).toBeCloseTo(0.25);
    expect(spanSec(grid, 2.5, 1)).toBeCloseTo(0.5);
    const out = setTransitionOut(three, grid, 0, { type: 'dip', beats: 0.5 });
    expect(out[0].transitionOut?.durationSec).toBe(0.25);
    expectOnBeats(out);
  });

  it('Apply to all cuts sets every cut but the last clip, cuts on beats', () => {
    const all = setAllTransitions(three, grid, { type: 'crossfade', beats: 4 });
    expect(all.map(c => c.transitionOut?.type)).toEqual([
      'crossfade',
      'crossfade',
      undefined,
    ]);
    expect(all[0].transitionOut?.durationSec).toBe(2);
    expectOnBeats(all);
    const cut = setAllTransitions(all, grid, { type: 'cut', beats: 0 });
    expect(cut.every(c => !c.transitionOut)).toBe(true);
  });
});

describe('new transitions (owner, 2026-11-24)', () => {
  it('keeps "ends on the beat" on timed transitions only', () => {
    const end = setTransitionOut(three, grid, 0, {
      type: 'luma',
      beats: 2,
      align: 'end',
    });
    expect(end[0].transitionOut).toEqual({
      type: 'luma',
      beats: 2,
      align: 'end',
      durationSec: 1,
    });
    const centred = setTransitionOut(end, grid, 0, { type: 'luma', beats: 2 });
    expect(centred[0].transitionOut?.align).toBeUndefined();
    expect(needsRenderedPreview(end)).toBe(true);
    const blur = setTransitionOut(three, grid, 0, { type: 'blur', beats: 1 });
    expect(needsRenderedPreview(blur)).toBe(false);
  });

  it('a match cut moves the next clip to the matched frame, keeping its length', () => {
    const out = setMatchCut(three, grid, 0, 9.3);
    expect(out[0].transitionOut).toEqual({ type: 'match', beats: 0 });
    expect(out[1].inSec).toBe(9.3);
    expect(out[1].outSec - out[1].inSec).toBeCloseTo(
      three[1].outSec - three[1].inSec,
    );
    expect(out[1].origin).toBe('user');
    expectOnBeats(out);
    // Never past the end of the footage.
    const late = setMatchCut(three, grid, 0, 30);
    expect(late[1].outSec).toBeLessThanOrEqual(20);
  });
});

describe('needsRenderedPreview', () => {
  it('is true only for a dissolve into a next clip', () => {
    expect(needsRenderedPreview(three)).toBe(false);
    const dip = setTransitionOut(three, grid, 0, { type: 'dip', beats: 1 });
    expect(needsRenderedPreview(dip)).toBe(false);
    const dissolve = setTransitionOut(three, grid, 1, {
      type: 'crossfade',
      beats: 2,
    });
    expect(needsRenderedPreview(dissolve)).toBe(true);
    const slide = setTransitionOut(three, grid, 0, { type: 'slide', beats: 1 });
    expect(needsRenderedPreview(slide)).toBe(true);
    const zoom = setTransitionOut(three, grid, 0, { type: 'zoom', beats: 1 });
    expect(needsRenderedPreview(zoom)).toBe(false); // one picture: plays live
  });
});

describe('effects (owner, 2026-11-24)', () => {
  it('lays effects on the clip beats; a freeze holds and the clip uses less footage', () => {
    const withFx = three.map((c, i) =>
      i === 0
        ? {
            ...c,
            effects: [
              { type: 'glow' as const, startBeat: 1, beats: 1, strength: 0.4 },
              { type: 'freeze' as const, startBeat: 2, beats: 2, strength: 1 },
            ],
          }
        : c,
    );
    const out = relayout(withFx, grid);
    const [glow, freeze] = out[0].effects ?? [];
    expect(glow).toMatchObject({ startSec: 0.5, durationSec: 0.5 });
    expect(freeze).toMatchObject({ startSec: 1, durationSec: 1 });
    // 4 beats = 2 s on the edit: 1 s of it is the hold, so 1 s of footage.
    expect(out[0].outSec - out[0].inSec).toBeCloseTo(1);
    expect(editLengthSec(out)).toBeCloseTo(editLengthSec(three));
  });

  it('a freeze always leaves a beat playing; a one-beat clip cannot freeze', () => {
    const one = relayout(
      [
        {
          ...clip('x', 2, 1),
          effects: [
            { type: 'freeze' as const, startBeat: 0, beats: 4, strength: 1 },
          ],
        },
      ],
      grid,
    );
    expect(one[0].effects).toBeUndefined();
    const four = relayout(
      [
        {
          ...clip('y', 2, 4),
          effects: [
            { type: 'freeze' as const, startBeat: 0, beats: 4, strength: 1 },
          ],
        },
      ],
      grid,
    );
    expect(four[0].effects?.[0].beats).toBe(3);
  });
});

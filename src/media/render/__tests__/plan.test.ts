import type { Timeline, TimelineClip } from 'stellar-core/types/timeline';
import {
  brightnessAt,
  clipTiming,
  dbToLinear,
  editPlan,
  fadeOutFactor,
  layerSourceUs,
  transitionAt,
  segmentAt,
  sourceUsAt,
} from '../plan';

// Ported case for case from the phone's Swift tests (ios/Tests/main.swift:
// "gains and fades", "Phase 14: speed and ramp steps…", "freeze frame…",
// the dips test's end fade): the web lays the edit out like the phone.

/** Swift test helper `clip(id, inSec, len)`. */
const clip = (
  id: string,
  inSec: number,
  len: number,
  extra: Partial<TimelineClip> = {},
): TimelineClip => ({
  id,
  uri: `u/${id}`,
  inSec,
  outSec: inSec + len,
  reasons: [],
  score: 0,
  sourceDurationSec: 20,
  ...extra,
});

const timeline = (
  clips: TimelineClip[],
  fade = 0,
): Pick<Timeline, 'clips' | 'fadeOutSec'> => ({ clips, fadeOutSec: fade });

const near = (a: number, b: number, eps = 1e-6): void =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(eps);

describe('render plan (↔ Swift TransitionPlan)', () => {
  it('gains and fades', () => {
    near(dbToLinear(-14), 0.1995, 1e-3);
    near(fadeOutFactor(0, 1_000_000, 1_000_000), 1);
    near(fadeOutFactor(1_500_000, 1_000_000, 1_000_000), 0.5);
    near(fadeOutFactor(3_000_000, 1_000_000, 1_000_000), 0);
    near(fadeOutFactor(1_000_000, 1_000_000, 0), 0);
  });

  it('end fade over the last fadeOutSec', () => {
    const p = editPlan(timeline([clip('a', 0, 4), clip('b', 0, 6)], 1));
    near(brightnessAt(p, 9_500_000), 0.5);
    near(brightnessAt(p, 6_000_000), 1);
    near(brightnessAt(p, 10_000_000), 0);
    expect(p.fadeStartUs).toBe(9_000_000);
  });

  it('a fade longer than the edit is the whole edit', () => {
    const p = editPlan(timeline([clip('a', 0, 0.5)], 1));
    expect([p.fadeUs, p.fadeStartUs]).toEqual([500_000, 0]);
  });

  it('clips back to back in whole ms; the segment at a time', () => {
    const p = editPlan(timeline([clip('a', 1, 2), clip('b', 5, 1.5)]));
    expect(p.top.map(s => [s.clipIndex, s.startMs, s.endMs, s.atMs])).toEqual([
      [0, 1000, 3000, 0],
      [1, 5000, 6500, 2000],
    ]);
    expect(p.totalUs).toBe(3_500_000);
    expect(segmentAt(p.top, 1_999_000)?.clipIndex).toBe(0);
    expect(segmentAt(p.top, 2_000_000)?.clipIndex).toBe(1);
    expect(segmentAt(p.top, 9_000_000)?.clipIndex).toBe(1); // past the end: the last
    expect(segmentAt([], 0)).toBeNull();
  });

  it('Phase 14: speed and ramp steps set the edit length; pieces add up to whole ms', () => {
    const a = clip('a', 2, 4, {
      speedSteps: [
        { fromSec: 2, toSec: 4, speed: 2 },
        { fromSec: 4, toSec: 6, speed: 0.5 },
      ],
    });
    const b = clip('b', 0, 2, { speed: 2 });
    expect(clipTiming(a).editMs).toBe(5000);
    expect(clipTiming(b).editMs).toBe(1000);
    const pieces = clipTiming(a).pieces;
    expect(pieces.map(p => p.editUs)).toEqual([1_000_000, 4_000_000]);
    const plan = editPlan(timeline([a, b]));
    expect(plan.top[1].atMs).toBe(5000);
    expect(plan.totalUs).toBe(6_000_000);
    expect(segmentAt(plan.top, 4_900_000)?.clipIndex).toBe(0);
    const odd = clipTiming(clip('a', 0, 1, { speed: 3 }));
    expect(odd.pieces.reduce((s, p) => s + p.editUs, 0) % 1000).toBe(0);
  });

  it('a sped clip shows its footage through the pieces', () => {
    const a = clip('a', 2, 4, {
      speedSteps: [
        { fromSec: 2, toSec: 4, speed: 2 },
        { fromSec: 4, toSec: 6, speed: 0.5 },
      ],
    });
    const plan = editPlan(timeline([a]));
    const [seg] = plan.top;
    const t = plan.timings[0];
    // 2× for 1 s of edit covers 2 s of footage; then 0.5×.
    expect(sourceUsAt(seg, t, 500_000)).toBe(3_000_000);
    expect(sourceUsAt(seg, t, 1_000_000)).toBe(4_000_000);
    expect(sourceUsAt(seg, t, 3_000_000)).toBe(5_000_000);
    expect(sourceUsAt(seg, t, 5_000_000)).toBe(5_999_999); // just inside the footage
  });

  it('freeze frame: three segments, the hold in the middle, length + hold', () => {
    const a = clip('a', 1, 1, {
      effects: [
        {
          type: 'freeze',
          startBeat: 0,
          beats: 2,
          strength: 1,
          startSec: 0.5,
          durationSec: 1,
        },
      ],
    });
    const t = clipTiming(a);
    expect([t.editMs, t.freezeAtMs]).toEqual([2000, 1500]);
    const p = editPlan(timeline([a, clip('b', 1, 2)]));
    expect(p.top).toHaveLength(4);
    expect(p.top[0]).toMatchObject({ startMs: 1000, endMs: 1500, atMs: 0 });
    expect(p.top[1]).toMatchObject({
      hold: true,
      atMs: 500,
      editMs: 1000,
      startMs: 1500,
    });
    expect(p.top[2]).toMatchObject({ startMs: 1500, endMs: 2000, atMs: 1500 });
    expect(p.top[3].atMs).toBe(2000);
    expect(p.totalUs).toBe(4_000_000);
    expect(segmentAt(p.top, 900_000)?.hold).toBe(true);
    expect(sourceUsAt(p.top[1], t, 1_200_000)).toBe(1_500_000);
    // A sped clip has no freeze.
    const sped = clipTiming({ ...a, speed: 2 });
    expect([sped.freezeMs, sped.editMs]).toEqual([0, 500]);
  });

  it('1× footage maps one to one', () => {
    const p = editPlan(timeline([clip('a', 3, 2), clip('b', 10, 2)]));
    expect(sourceUsAt(p.top[0], p.timings[0], 250_000)).toBe(3_250_000);
    expect(sourceUsAt(p.top[1], p.timings[1], 2_500_000)).toBe(10_500_000);
  });
});

describe('transitions on two layers', () => {
  const dissolve = (sec: number, align?: 'end') => ({
    transitionOut: {
      type: 'crossfade' as const,
      beats: 1,
      durationSec: sec,
      ...(align ? { align } : {}),
    },
  });

  it('a Dissolve is centred on its cut; A runs past its out-point, B starts before its in-point', () => {
    const plan = editPlan(
      timeline([clip('a', 2, 3, dissolve(1)), clip('b', 5, 3)]),
    );
    expect(plan.transitions).toHaveLength(1);
    const tr = plan.transitions[0];
    expect([tr.startUs, tr.cutUs, tr.endUs]).toEqual([
      2_500_000, 3_000_000, 3_500_000,
    ]);
    expect([tr.aSeg, tr.bSeg]).toEqual([0, 1]);
    // A at 2.5 s of the edit shows its 4.5 s; at 3.4 s it is in its handle, 5.4 s.
    expect(layerSourceUs(plan, tr, 'a', 2_500_000)).toBe(4_500_000);
    expect(layerSourceUs(plan, tr, 'a', 3_400_000)).toBe(5_400_000);
    // B before the cut shows footage before its in-point (5 s).
    expect(layerSourceUs(plan, tr, 'b', 2_600_000)).toBe(4_600_000);
    expect(transitionAt(plan, 3_000_000)?.progress).toBeCloseTo(0.5);
    expect(transitionAt(plan, 3_600_000)).toBeNull();
  });

  it('ending on the beat, capped at half a clip; held at the file ends', () => {
    const plan = editPlan(
      timeline([clip('a', 0.2, 1, dissolve(2, 'end')), clip('b', 0, 3)]),
    );
    const tr = plan.transitions[0];
    expect([tr.startUs, tr.endUs]).toEqual([500_000, 1_000_000]);
    // B starts at 0 s of its file: nothing before it, so its first frame.
    expect(layerSourceUs(plan, tr, 'b', 600_000)).toBe(0);
    // A past the end of a 1.3 s file holds its last frame.
    expect(layerSourceUs(plan, tr, 'a', 999_000, 1_100_000)).toBe(1_099_999);
  });

  it('cuts, match cuts, and sped or frozen clips get no layers', () => {
    const cut = { transitionOut: { type: 'cut' as const, beats: 0 } };
    expect(
      editPlan(timeline([clip('a', 0, 2, cut), clip('b', 0, 2)])).transitions,
    ).toEqual([]);
    expect(
      editPlan(
        timeline([
          clip('a', 0, 2, { ...dissolve(1), speed: 2 }),
          clip('b', 0, 2),
        ]),
      ).transitions,
    ).toEqual([]);
  });
});

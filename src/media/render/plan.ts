import type {
  Timeline,
  TimelineClip,
  TransitionType,
} from 'stellar-core/types/timeline';

/*
 * The edit laid out on its own clock, for the web player and (later) the
 * exporter: a line-for-line port of the phone's shared plan (Swift
 * `Core/Timeline.swift` clip timing and `Core/TransitionPlan.swift`; Android
 * CompositionBuilder / ClipSpeed), tested with the same cases. Times are
 * whole ms or µs, as there, so cuts land on the same frames everywhere.
 *
 * Built from the timeline as the phone's renderers get it
 * (stellar-core `forNative`): ramps arrive as `speedSteps`.
 */

/** Seconds → whole ms (Swift `msOf`: rounded half away from zero; times are ≥ 0). */
export function msOf(sec: number): number {
  return Math.round(sec * 1000);
}

/** Decibels → a linear gain (Swift `Fades.dbToLinear`). */
export function dbToLinear(db: number): number {
  return 10 ** (db / 20);
}

/** One piece of a sped clip: source µs from its in-point, and how long it plays. */
export type SpeedPiece = { sourceUs: number; lengthUs: number; editUs: number };

/** A clip's timing on the edit (Swift `TimelineClip` timing properties). */
export type ClipTiming = {
  inMs: number;
  outMs: number;
  /** Footage after clipping, ms. */
  lengthMs: number;
  /** Not 1× (a speed or a ramp). */
  sped: boolean;
  /** A Freeze frame's hold, whole ms (0 = none; never on sped clips). */
  freezeMs: number;
  /** Where the hold starts in the footage, ms. */
  freezeAtMs: number;
  /** Length on the edit, ms: the footage through its speed, plus the hold. */
  editMs: number;
  /** How the footage maps onto the edit (sped clips; else empty). */
  pieces: SpeedPiece[];
};

export function clipTiming(c: TimelineClip): ClipTiming {
  const inMs = msOf(c.inSec);
  const outMs = msOf(c.outSec);
  const lengthMs = outMs - inMs;
  const steps = c.speedSteps ?? [];
  const sped = (c.speed ?? 1) !== 1 || steps.length > 0;
  const freeze = sped ? undefined : c.effects?.find(e => e.type === 'freeze');
  const freezeMs = freeze ? msOf(freeze.durationSec ?? 0) : 0;
  const freezeAtMs = freeze
    ? Math.min(msOf(c.inSec + (freeze.startSec ?? 0)), outMs)
    : 0;
  const pieces = sped ? speedPieces(c, lengthMs) : [];
  const editMs =
    (sped ? pieces.reduce((sum, p) => sum + p.editUs, 0) / 1000 : lengthMs) +
    freezeMs;
  return { inMs, outMs, lengthMs, sped, freezeMs, freezeAtMs, editMs, pieces };
}

/** Swift `speedPieces`: the last piece takes the rounding, so the clip is whole ms. */
function speedPieces(c: TimelineClip, lengthMs: number): SpeedPiece[] {
  const clipped = lengthMs * 1000;
  const steps = c.speedSteps ?? [];
  let raw: [number, number, number][];
  if (steps.length === 0) {
    raw = [[0, clipped, c.speed ?? 1]];
  } else {
    raw = [];
    steps.forEach((st, k) => {
      const a =
        k === 0 ? 0 : Math.max(0, Math.round((st.fromSec - c.inSec) * 1e6));
      const b =
        k === steps.length - 1
          ? clipped
          : Math.min(clipped, Math.round((st.toSec - c.inSec) * 1e6));
      if (b > a) raw.push([a, b - a, st.speed]);
    });
  }
  const pieces = raw.map(([sourceUs, lengthUs, speed]) => ({
    sourceUs,
    lengthUs,
    editUs: Math.round(lengthUs / speed),
  }));
  const total = pieces.reduce((sum, p) => sum + p.editUs, 0);
  const target = Math.floor((total + 500) / 1000) * 1000;
  if (pieces.length > 0) pieces[pieces.length - 1].editUs += target - total;
  return pieces;
}

/**
 * Footage [startMs, endMs) of a clip placed at edit [atMs], [editMs] long on
 * the edit (≠ the footage when sped). A hold shows one frame for [editMs].
 */
export type Segment = {
  clipIndex: number;
  startMs: number;
  endMs: number;
  atMs: number;
  editMs: number;
  hold: boolean;
};

/** Footage a held frame takes from the source (one frame at 30 fps, a little over). */
export const HOLD_SOURCE_MS = 34;

/**
 * A whole clip as segments placed at [atMs]: one, or for a Freeze frame
 * three (Swift `TransitionPlan.pieces`).
 */
export function clipSegments(
  clipIndex: number,
  t: ClipTiming,
  atMs: number,
): Segment[] {
  const seg = (
    startMs: number,
    endMs: number,
    at: number,
    editMs = endMs - startMs,
    hold = false,
  ): Segment => ({ clipIndex, startMs, endMs, atMs: at, editMs, hold });
  if (t.freezeMs === 0) return [seg(t.inMs, t.outMs, atMs, t.editMs)];
  const f = Math.max(t.inMs, t.freezeAtMs);
  const out: Segment[] = [];
  let at = atMs;
  if (f > t.inMs) {
    out.push(seg(t.inMs, f, at));
    at += f - t.inMs;
  }
  const from = Math.max(t.inMs, Math.min(f, t.outMs - HOLD_SOURCE_MS));
  out.push(seg(from, from + HOLD_SOURCE_MS, at, t.freezeMs, true));
  at += t.freezeMs;
  if (t.outMs > f) out.push(seg(f, t.outMs, at));
  return out;
}

/** The edit on its clock: what the top layer shows when, and the end fade. */
export type EditPlan = {
  timings: ClipTiming[];
  /** Where each clip starts on the edit, ms. */
  clipStartMs: number[];
  top: Segment[];
  /** Transitions drawn on two layers (none at a plain cut). */
  transitions: PlannedTransition[];
  totalUs: number;
  fadeStartUs: number;
  fadeUs: number;
};

export function editPlan(
  timeline: Pick<Timeline, 'clips' | 'fadeOutSec'>,
): EditPlan {
  const timings = timeline.clips.map(clipTiming);
  const top: Segment[] = [];
  const clipStartMs: number[] = [];
  let at = 0;
  timings.forEach((t, i) => {
    clipStartMs.push(at);
    top.push(...clipSegments(i, t, at));
    at += t.editMs;
  });
  const totalUs = at * 1000;
  const fadeUs = Math.min(Math.round(timeline.fadeOutSec * 1e6), totalUs);
  return {
    timings,
    clipStartMs,
    top,
    transitions: planTransitions(timeline.clips, timings, clipStartMs, top),
    totalUs,
    fadeStartUs: totalUs - fadeUs,
    fadeUs,
  };
}

/** The segment showing at edit µs (Swift `TransitionPlan.segment`); the last one past the end. */
export function segmentAt(
  layer: readonly Segment[],
  timeUs: number,
): Segment | null {
  const i = segmentIndexAt(layer, timeUs);
  return i < 0 ? null : layer[i];
}

/** The index of the segment showing at edit µs (-1 before the first). */
export function segmentIndexAt(
  layer: readonly Segment[],
  timeUs: number,
): number {
  const ms = Math.trunc(timeUs / 1000);
  for (let i = 0; i < layer.length; i += 1) {
    const s = layer[i];
    if (ms >= s.atMs && ms < s.atMs + s.editMs) return i;
  }
  const last = layer.length - 1;
  return last >= 0 && ms >= layer[last].atMs ? last : -1;
}

/** 1 before [startUs], falling linearly to 0 at start + duration (Swift `Fades.fadeOutFactor`). */
export function fadeOutFactor(
  timeUs: number,
  startUs: number,
  durationUs: number,
): number {
  if (durationUs <= 0) return timeUs < startUs ? 1 : 0;
  if (timeUs <= startUs) return 1;
  if (timeUs >= startUs + durationUs) return 0;
  return 1 - (timeUs - startUs) / durationUs;
}

/** Picture brightness at edit µs: the end fade (dips come with transitions). */
export function brightnessAt(plan: EditPlan, timeUs: number): number {
  return plan.fadeUs > 0
    ? fadeOutFactor(timeUs, plan.fadeStartUs, plan.fadeUs)
    : 1;
}

/**
 * The source µs a segment shows at edit µs: the held frame, the footage
 * through its speed pieces, or 1:1. Clamped inside the segment's footage.
 */
export function sourceUsAt(
  seg: Segment,
  timing: ClipTiming,
  timeUs: number,
): number {
  const startUs = seg.startMs * 1000;
  const endUs = seg.endMs * 1000;
  if (seg.hold) return startUs;
  const offset = Math.max(0, timeUs - seg.atMs * 1000);
  let sourceUs = startUs + offset;
  if (timing.sped) {
    let edited = 0;
    sourceUs = endUs;
    for (const p of timing.pieces) {
      if (offset < edited + p.editUs) {
        sourceUs =
          timing.inMs * 1000 +
          p.sourceUs +
          ((offset - edited) * p.lengthUs) / p.editUs;
        break;
      }
      edited += p.editUs;
    }
  }
  return Math.min(Math.max(sourceUs, startUs), Math.max(startUs, endUs - 1));
}

/** Transitions that take no time (no layers). */
const INSTANT: readonly TransitionType[] = ['cut', 'match'];

/**
 * A transition between clip [aClip] and the next, over [startUs, endUs)
 * of the edit around its cut (`cutUs`): centred on the cut, or ending on
 * it (`align: 'end'`), each side at most half its clip. Both clips show at
 * once: A runs on past its out-point and B starts before its in-point
 * (the footage either side, "handles"; held at the file's ends).
 */
export type PlannedTransition = {
  type: TransitionType;
  aClip: number;
  bClip: number;
  /** Their segments in `top` (A's last, B's first). */
  aSeg: number;
  bSeg: number;
  cutUs: number;
  startUs: number;
  endUs: number;
};

function planTransitions(
  clips: readonly TimelineClip[],
  timings: readonly ClipTiming[],
  clipStartMs: readonly number[],
  top: readonly Segment[],
): PlannedTransition[] {
  const out: PlannedTransition[] = [];
  clips.forEach((a, i) => {
    const b = clips[i + 1];
    const t = a.transitionOut;
    if (!b || !t || INSTANT.includes(t.type)) return;
    const ta = timings[i];
    const tb = timings[i + 1];
    // Sped and frozen clips cut (their footage isn't 1:1 with the edit),
    // as on the phone.
    if (ta.sped || tb.sped || ta.freezeMs > 0 || tb.freezeMs > 0) return;
    const lengthUs = Math.round((t.durationSec ?? 0) * 1e6);
    if (lengthUs <= 0) return;
    const cutUs = clipStartMs[i + 1] * 1000;
    const halfA = (ta.editMs * 1000) / 2;
    const halfB = (tb.editMs * 1000) / 2;
    const before =
      t.align === 'end'
        ? Math.min(lengthUs, halfA)
        : Math.min(lengthUs / 2, halfA);
    const after = t.align === 'end' ? 0 : Math.min(lengthUs / 2, halfB);
    if (before + after <= 0) return;
    out.push({
      type: t.type,
      aClip: i,
      bClip: i + 1,
      aSeg: top.findIndex(s => s.clipIndex === i + 1) - 1,
      bSeg: top.findIndex(s => s.clipIndex === i + 1),
      cutUs,
      startUs: Math.round(cutUs - before),
      endUs: Math.round(cutUs + after),
    });
  });
  return out;
}

/** The transition under edit µs [timeUs], with how far through it is (0–1). */
export function transitionAt(
  plan: EditPlan,
  timeUs: number,
): { transition: PlannedTransition; progress: number } | null {
  for (const tr of plan.transitions) {
    if (timeUs >= tr.startUs && timeUs < tr.endUs) {
      return {
        transition: tr,
        progress: (timeUs - tr.startUs) / (tr.endUs - tr.startUs),
      };
    }
  }
  return null;
}

/**
 * The source µs clip A or B shows at edit µs [timeUs] of a transition: as
 * on the edit, carried on past A's out-point or before B's in-point (the
 * handles), clamped to the file ([sourceUs] long when known).
 */
export function layerSourceUs(
  plan: EditPlan,
  tr: PlannedTransition,
  layer: 'a' | 'b',
  timeUs: number,
  sourceUs?: number,
): number {
  const timing = plan.timings[layer === 'a' ? tr.aClip : tr.bClip];
  const from = layer === 'a' ? timing.outMs * 1000 : timing.inMs * 1000;
  const at = from + (timeUs - tr.cutUs);
  const end = sourceUs !== undefined ? Math.max(0, sourceUs - 1) : Infinity;
  return Math.min(Math.max(0, at), end);
}

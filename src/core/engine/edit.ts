import type { Preset } from '../types/engine';
import type { Track } from '../types/music';
import type { ClipSignals } from '../types/signals';
import type {
  ClipEffect,
  EffectType,
  TimelineClip,
  Transition,
  TransitionType,
  RampPoint,
} from '../types/timeline';
import { PEAK_POSITION } from './beats';
export { musicStartOf } from './beats';
import { scoreClip, signalsForMode } from './score';
import type { EditingMode } from '../state/features';
import { freezeSecOf, layEffects } from './effects';
import { effectiveSpeed } from './speed';
import { MIN_SCORE, peakTime } from './select';

/**
 * Manual edits in the Editor (§3.2 screen 5, §9.6 "editor trims also snap to
 * beats"). Pure: each operation takes the clips and returns new clips.
 *
 * Model: clips sit back to back on the music's beat grid from
 * `music.startSec`; clip i lasts `beatCount` beats. After any change the
 * clips are re-laid on the grid (`relayout`) so every cut stays on a beat:
 * each clip keeps its in-point (or out-point, for a start-trim) and gets the
 * length of its beats at its new position.
 */

/** A clip never gets shorter than this many seconds by trimming. */
export const MIN_EDIT_CLIP_SEC = 1;

/** Beats of the track from where the edit starts. */
export function editGrid(track: Track, musicStartSec: number): number[] {
  return track.beats.filter(b => b >= musicStartSec - 1e-6);
}

/** Seconds from grid beat [from] to [from + count] (extends past the end). */
export function spanSec(
  grid: readonly number[],
  from: number,
  count: number,
): number {
  if (grid.length < 2) return count * 0.5;
  const last = grid.length - 1;
  const beatSec = (grid[last] - grid[0]) / last;
  const whole = (i: number): number =>
    i <= last ? grid[i] : grid[last] + (i - last) * beatSec;
  // Half beats (a ½-beat transition) fall between two grid beats.
  const at = (x: number): number => {
    const i = Math.floor(x);
    const f = x - i;
    return f < 1e-9 ? whole(i) : whole(i) + f * (whole(i + 1) - whole(i));
  };
  return at(from + count) - at(from);
}

/**
 * Playback speed of a clip (Phase 14), 1 when unset. A ramped clip counts
 * as the one speed that gives it the same length (engine/speed).
 */
export const speedOf = (c: {
  speed?: number;
  speedRamp?: readonly RampPoint[];
}): number =>
  c.speedRamp && c.speedRamp.length > 1
    ? effectiveSpeed(c.speedRamp)
    : c.speed ?? 1;

/**
 * How long a clip lasts in the edit, seconds: its source span divided by
 * its speed (a 2× clip covers 4 s of footage in 2 s of edit), plus any
 * Freeze frame it holds (owner's Effects design, 2026-11-24).
 */
export const editSecOf = (c: {
  inSec: number;
  outSec: number;
  speed?: number;
  speedRamp?: readonly RampPoint[];
  effects?: readonly ClipEffect[];
}): number => (c.outSec - c.inSec) / speedOf(c) + freezeSecOf(c);

/** Beat count of a clip: stored, or worked out from its length. */
export function beatsOf(clip: TimelineClip, beatSec: number): number {
  return clip.beatCount ?? Math.max(1, Math.round(editSecOf(clip) / beatSec));
}

/** Length of the source video, or the clip's out-point if unknown. */
const sourceOf = (c: TimelineClip): number => c.sourceDurationSec ?? c.outSec;

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/**
 * Lays the clips back to back on the grid. Each clip keeps its in-point,
 * except [keepOut] (a start-trimmed clip), which keeps its out-point. Clips
 * are shifted to stay inside their source video.
 */
export function relayout(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  keepOut: number | null = null,
): TimelineClip[] {
  const beatSec = beatSecOf(grid);
  let at = 0;
  return clips.map((clip, i) => {
    const k = beatsOf(clip, beatSec);
    const startBeat = at;
    // Effects stay inside the clip, timed on its beats.
    const effects = clip.effects?.length
      ? layEffects(clip.effects, k, (from, n) =>
          round3(spanSec(grid, startBeat + from, n)),
        )
      : [];
    // Edit seconds on the grid, less a Freeze frame's hold; the source span
    // is that times the speed.
    const span =
      (spanSec(grid, at, k) - freezeSecOf({ ...clip, effects })) *
      speedOf(clip);
    at += k;
    const src = sourceOf(clip);
    const wanted = i === keepOut ? clip.outSec - span : clip.inSec;
    const inSec = Math.min(Math.max(0, wanted), Math.max(0, src - span));
    const laid: TimelineClip = {
      ...clip,
      beatCount: k,
      inSec: round3(inSec),
      outSec: round3(inSec + span),
    };
    if (effects.length > 0) laid.effects = effects;
    else delete laid.effects;
    const t = clip.transitionOut;
    if (t && !isInstant(t.type)) {
      // Seconds of its beats at this cut, so it follows the music.
      laid.transitionOut = {
        ...t,
        durationSec: round3(spanSec(grid, at, t.beats)),
      };
    }
    return laid;
  });
}

/** Transitions offered (Phase 10; whip, blur, luma, match: owner's design 2026-11-24). */
export const BUILT_TRANSITIONS: readonly TransitionType[] = [
  'cut',
  'dip',
  'crossfade',
  'slide',
  'zoom',
  'whip',
  'blur',
  'luma',
  'match',
];

/** Lengths a transition can have, in beats (owner's design, 2026-11-24). */
export const TRANSITION_LENGTHS: readonly number[] = [0.5, 1, 2, 4];

/**
 * With Cut on the beat off the grid is 0.1 s steps; a "beat" of the length
 * controls (transition stops, freeze hold) is then this long, so ½ · 1 · 2 ·
 * 4 read 0.25 · 0.5 · 1 · 2 s (mobile R1, 2026-12-02).
 */
export const FREE_BEAT_SEC = 0.5;
/** New effects with Cut on the beat off: seconds (freeze holds longer). */
export const FREE_EFFECT_SEC = 1;
export const FREE_FREEZE_SEC = 1.5;

/** A grid of 0.1 s steps (Cut on the beat off, long videos), not music beats. */
const isFree = (grid: readonly number[]): boolean => beatSecOf(grid) < 0.2;

/**
 * Grid steps in one beat of the length controls: 1 on the music's beats,
 * FREE_BEAT_SEC worth (5) on the 0.1 s grid. Store choice × this; show
 * stored ÷ this.
 */
export function stepsPerBeat(grid: readonly number[]): number {
  return isFree(grid)
    ? Math.max(1, Math.round(FREE_BEAT_SEC / beatSecOf(grid)))
    : 1;
}

/**
 * A new effect's length in grid steps: one beat; with Cut on the beat off,
 * FREE_EFFECT_SEC (a freeze FREE_FREEZE_SEC).
 */
export function newEffectBeats(
  type: EffectType,
  grid: readonly number[],
): number {
  if (!isFree(grid)) return 1;
  const sec = type === 'freeze' ? FREE_FREEZE_SEC : FREE_EFFECT_SEC;
  return Math.max(1, Math.round(sec / beatSecOf(grid)));
}

/** Transitions that take no time: the length slider is off for them. */
export function isInstant(type: TransitionType): boolean {
  return type === 'cut' || type === 'match';
}

/** The transition as stored on its clip: none for a cut; no length for a match cut. */
function stored(transition: Transition): Transition | undefined {
  if (transition.type === 'cut') return undefined;
  return {
    type: transition.type,
    beats: isInstant(transition.type) ? 0 : transition.beats,
    ...(transition.align === 'end' && !isInstant(transition.type)
      ? { align: 'end' as const }
      : {}),
  };
}

/**
 * Gives every cut of the edit the same transition ("Apply to all cuts"),
 * re-laid once so each length matches its beats.
 */
export function setAllTransitions(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  transition: Transition,
): TimelineClip[] {
  const out = stored(transition);
  const next = clips.map((c, i) => {
    const rest = { ...c };
    delete rest.transitionOut;
    return !out || i === clips.length - 1
      ? rest
      : { ...rest, transitionOut: { ...out } };
  });
  return relayout(next, grid);
}

/** Transitions that show two clips at once (two picture layers). */
const LAYERED: readonly TransitionType[] = [
  'crossfade',
  'slide',
  'whip',
  'luma',
];

/**
 * Whether the edit has a Dissolve or Slide into a next clip. Those need two
 * picture layers, which only the exporter draws (also for the preview
 * file); the live player shows the other transitions.
 */
export function needsRenderedPreview(clips: readonly TimelineClip[]): boolean {
  return clips.slice(0, -1).some(c => isLayered(c.transitionOut?.type));
}

/** Whether a transition type shows two clips at once (Dissolve, Slide). */
export function isLayered(type: TransitionType | undefined): boolean {
  return !!type && LAYERED.includes(type);
}

/**
 * Sets the transition from clip [index] into the next one (a cut removes
 * it). The clips are re-laid so its length in seconds matches its beats.
 */
export function setTransitionOut(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  transition: Transition,
): TimelineClip[] {
  if (index < 0 || index >= clips.length - 1) return [...clips];
  const out = stored(transition);
  const next = clips.map((c, i) => {
    if (i !== index) return c;
    const rest = { ...c };
    delete rest.transitionOut;
    return out ? { ...rest, transitionOut: out } : rest;
  });
  return relayout(next, grid);
}

/**
 * Match cut: clip [index + 1] starts at [inSec] of its footage (the frame
 * native `matchFrame` found), keeping its length, with a match cut into it.
 * The clip counts as the user's.
 */
export function setMatchCut(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  inSec: number,
): TimelineClip[] {
  const b = clips[index + 1];
  if (!b) return [...clips];
  const span = b.outSec - b.inSec;
  const src = sourceOf(b);
  const start = round3(Math.min(Math.max(0, inSec), Math.max(0, src - span)));
  const moved = clips.map((c, i) =>
    i === index + 1
      ? {
          ...c,
          inSec: start,
          outSec: round3(start + span),
          origin: 'user' as const,
        }
      : c,
  );
  return setTransitionOut(moved, grid, index, { type: 'match', beats: 0 });
}

export function beatSecOf(grid: readonly number[]): number {
  return grid.length < 2
    ? 0.5
    : (grid[grid.length - 1] - grid[0]) / (grid.length - 1);
}

/**
 * Re-cuts hand-edited clips onto another track's grid: each clip keeps its
 * in-point and gets the beat count closest to its current length, so the
 * edit keeps its shape and every cut lands on a beat of the new track.
 */
export function retime(
  clips: readonly TimelineClip[],
  grid: readonly number[],
): TimelineClip[] {
  const beatSec = beatSecOf(grid);
  const counted = clips.map(clip => ({
    ...clip,
    beatCount: Math.max(1, Math.round(editSecOf(clip) / beatSec)),
  }));
  return relayout(counted, grid);
}

/** Total length of the clips in seconds. */
export function editLengthSec(clips: readonly TimelineClip[]): number {
  return clips.reduce((sum, c) => sum + editSecOf(c), 0);
}

type Span = { inSec: number; outSec: number };

const overlaps = (a: Span, b: Span): boolean =>
  a.inSec < b.outSec && a.outSec > b.inSec;

export type TrimEdge = 'start' | 'end';

/** Why a trim can't go further. */
type TrimBlock = 'shortest' | 'videoStart' | 'videoEnd' | 'clash';

type TrimPlan =
  | { block: TrimBlock }
  | { block: null; k: number; inSec: number; length: number };

function planTrim(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  edge: TrimEdge,
  deltaBeats: number,
): TrimPlan | null {
  const clip = clips[index];
  if (!clip || deltaBeats === 0) return null;
  const beatSec = beatSecOf(grid);
  const k = beatsOf(clip, beatSec) + deltaBeats;
  const at = clips
    .slice(0, index)
    .reduce((sum, c) => sum + beatsOf(c, beatSec), 0);
  if (k < 1) return { block: 'shortest' };
  const editLength = spanSec(grid, at, k);
  if (editLength < MIN_EDIT_CLIP_SEC - 1e-6) return { block: 'shortest' };
  const length = editLength * speedOf(clip);

  const src = sourceOf(clip);
  const inSec = edge === 'start' ? clip.outSec - length : clip.inSec;
  if (inSec < -1e-6) return { block: 'videoStart' };
  if (inSec + length > src + 1e-6) return { block: 'videoEnd' };
  // Growing into another highlight of the same video would show it twice.
  const span = { inSec: inSec + 1e-6, outSec: inSec + length - 1e-6 };
  const clash = clips.some(
    (c, i) => i !== index && c.uri === clip.uri && overlaps(span, c),
  );
  if (deltaBeats > 0 && clash) return { block: 'clash' };
  return { block: null, k, inSec, length };
}

/**
 * Lengthens (+) or shortens (−) clip [index] by [deltaBeats] at one edge.
 * Start: the in-point moves, the out-point stays. End: the reverse.
 * Returns null if the trim isn't possible.
 */
export function trimClip(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  edge: TrimEdge,
  deltaBeats: number,
): TimelineClip[] | null {
  const plan = planTrim(clips, grid, index, edge, deltaBeats);
  if (!plan || plan.block) return null;
  const { k, inSec, length } = plan;
  const next = clips.map((c, i) =>
    i === index ? { ...c, beatCount: k, inSec, outSec: inSec + length } : c,
  );
  return relayout(next, grid, edge === 'start' ? index : null);
}

/** Step a slid in-point is rounded to, seconds. */
export const SLIDE_STEP_SEC = 0.1;

/**
 * Slides clip [index] [deltaSec] along its source video (Edit highlights:
 * drag a highlight). Its length, and so every cut on the reel, stays the
 * same; it stops at the video's ends and at other highlights of the same
 * video. Returns null when it can't move.
 */
export function slideClip(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  deltaSec: number,
): TimelineClip[] | null {
  const clip = clips[index];
  if (!clip) return null;
  const length = clip.outSec - clip.inSec;
  let lo = 0;
  let hi = sourceOf(clip);
  clips.forEach((c, i) => {
    if (i === index || c.uri !== clip.uri) return;
    if (c.outSec <= clip.inSec + 1e-6) lo = Math.max(lo, c.outSec);
    else if (c.inSec >= clip.outSec - 1e-6) hi = Math.min(hi, c.inSec);
  });
  if (hi - lo < length - 1e-6) return null;
  const wanted =
    Math.round((clip.inSec + deltaSec) / SLIDE_STEP_SEC) * SLIDE_STEP_SEC;
  const inSec = round3(Math.min(Math.max(lo, wanted), hi - length));
  if (Math.abs(inSec - clip.inSec) < 1e-3) return null;
  const next = clips.map((c, i) =>
    i === index ? { ...c, inSec, outSec: round3(inSec + length) } : c,
  );
  return relayout(next, grid);
}

/** Removes clip [index]; the edit always keeps at least one clip. */
export function removeClip(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
): TimelineClip[] | null {
  if (clips.length <= 1 || !clips[index]) return null;
  return relayout(
    clips.filter((_, i) => i !== index),
    grid,
  );
}

/** Moves clip [from] to position [to]. */
export function moveClip(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  from: number,
  to: number,
): TimelineClip[] | null {
  const target = Math.max(0, Math.min(clips.length - 1, to));
  if (from === target || !clips[from]) return null;
  const next = [...clips];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  return relayout(next, grid);
}

/**
 * "+ Add highlight" (design §3.2 screen 5): adds a moment of the user's own
 * from the first unused stretch of clip [index]'s source video, right after
 * it. Its length is the beat count closest to [targetSec] that fits the gap
 * (at least MIN_EDIT_CLIP_SEC). Returns null when the source has no unused
 * stretch that long.
 */
export function addHighlight(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  targetSec: number,
): TimelineClip[] | null {
  const clip = clips[index];
  if (!clip) return null;
  const src = sourceOf(clip);
  const used = clips
    .filter(c => c.uri === clip.uri)
    .sort((a, b) => a.inSec - b.inSec);
  let from = 0;
  let gap: Span | null = null;
  for (const u of used) {
    if (u.inSec - from >= MIN_EDIT_CLIP_SEC - 1e-6) {
      gap = { inSec: from, outSec: u.inSec };
      break;
    }
    from = Math.max(from, u.outSec);
  }
  if (!gap && src - from >= MIN_EDIT_CLIP_SEC - 1e-6) {
    gap = { inSec: from, outSec: src };
  }
  if (!gap) return null;

  const beatSec = beatSecOf(grid);
  const minBeats = Math.ceil(MIN_EDIT_CLIP_SEC / beatSec - 1e-6);
  const maxBeats = Math.floor((gap.outSec - gap.inSec) / beatSec + 1e-6);
  if (maxBeats < minBeats) return null;
  const k = Math.min(
    maxBeats,
    Math.max(minBeats, Math.round(targetSec / beatSec)),
  );
  const inSec = round3(gap.inSec);
  const added: TimelineClip = {
    id: `${clip.id.split('~')[0]}+${Math.round(inSec * 1000)}`,
    uri: clip.uri,
    inSec,
    outSec: round3(inSec + k * beatSec),
    reasons: [],
    score: 0,
    beatCount: k,
    sourceDurationSec: clip.sourceDurationSec,
    origin: 'user',
  };
  const next = [...clips];
  next.splice(index + 1, 0, added);
  return relayout(next, grid);
}

/**
 * "Other moment" (§3.2): swaps clip [index] for the best window of the same
 * video that isn't already in the edit and wasn't shown before ([tried]).
 * Keeps the clip's beat length; puts the new moment's peak ~35 % in.
 * Returns null when the video has no other good moment.
 */
export function otherMoment(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  signals: ClipSignals,
  preset: Preset,
  tried: readonly Span[] = [],
  mode: EditingMode = 'standard',
): TimelineClip[] | null {
  const clip = clips[index];
  if (!clip || clip.uri !== signals.uri) return null;
  const length = clip.outSec - clip.inSec;
  const taken: Span[] = [...tried, ...clips.filter(c => c.uri === clip.uri)];
  const candidates = scoreClip(signalsForMode(signals, mode), preset)
    .filter(w => w.score > MIN_SCORE)
    .sort((a, b) => b.score - a.score);

  for (const w of candidates) {
    const peak = peakTime(signals, w.startSec, w.endSec);
    const src = signals.durationSec;
    const inSec = Math.min(
      Math.max(0, peak - PEAK_POSITION * length),
      Math.max(0, src - length),
    );
    const span = { inSec, outSec: inSec + length };
    if (taken.some(t => overlaps(t, span))) continue;
    const next = clips.map((c, i) =>
      i === index
        ? {
            ...c,
            id: `${c.id.split('~')[0]}~${Math.round(inSec * 1000)}`,
            inSec,
            outSec: inSec + length,
            score: Math.round(w.score * 1000) / 1000,
            reasons: w.reasons,
            faceCount: w.faceCount ?? 0,
            sourceDurationSec: src,
          }
        : c,
    );
    return relayout(next, grid);
  }
  return null;
}

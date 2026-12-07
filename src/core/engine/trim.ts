import type { Preset } from '../types/engine';
import type { ClipSignals } from '../types/signals';
import type { Reason, TimelineClip } from '../types/timeline';
import { PEAK_POSITION } from './beats';
import type { Track } from '../types/music';
import { beatSecOf, editGrid, editSecOf, relayout, speedOf } from './edit';
import { FREE_GRID } from './longEdit';
import { scoreClip, signalsForMode } from './score';
import type { EditingMode } from '../state/features';
import { MIN_SCORE, peakTime } from './select';

/**
 * Trim (owner's Edit video design, 2026-11-25): the selected clip's part of
 * its source video, chosen by dragging two edges on a filmstrip of the
 * whole source, with "Find best part" from the cached scores (§9.3, no new
 * analysis). Pure helpers.
 */

type Span = { inSec: number; outSec: number };

// Worklets too: Trim's drags run these on the UI thread.
function round3(x: number): number {
  'worklet';
  return Math.round(x * 1000) / 1000;
}

/**
 * Where clip [index]'s part may go: inside its source video and not into
 * another moment of the same video (like Edit highlights' trims).
 */
export function trimBounds(
  clips: readonly TimelineClip[],
  index: number,
  sourceSec: number,
): { lo: number; hi: number } {
  const clip = clips[index];
  let lo = 0;
  let hi = sourceSec;
  if (!clip) return { lo, hi };
  clips.forEach((c, i) => {
    if (i === index || c.uri !== clip.uri) return;
    if (c.outSec <= clip.inSec + 1e-6) lo = Math.max(lo, c.outSec);
    else if (c.inSec >= clip.outSec - 1e-6) hi = Math.min(hi, c.inSec);
  });
  return { lo, hi };
}

/**
 * Moves one edge of [span] by [deltaSec] (from where the drag began), in
 * [stepSec] steps of length (whole beats when Cut on the beat is on), at
 * least one step long and inside [bounds]. The other edge stays.
 */
export function dragEdge(
  span: Span,
  edge: 'start' | 'end',
  deltaSec: number,
  stepSec: number,
  bounds: { lo: number; hi: number },
): Span {
  'worklet';
  const length = span.outSec - span.inSec;
  const room =
    edge === 'start' ? span.outSec - bounds.lo : bounds.hi - span.inSec;
  const maxSteps = Math.max(1, Math.floor(room / stepSec + 1e-6));
  const wanted = edge === 'start' ? length - deltaSec : length + deltaSec;
  const steps = Math.min(maxSteps, Math.max(1, Math.round(wanted / stepSec)));
  const next = steps * stepSec;
  return edge === 'start'
    ? { inSec: round3(span.outSec - next), outSec: span.outSec }
    : { inSec: span.inSec, outSec: round3(span.inSec + next) };
}

/** Step a slid part's in-point is rounded to, seconds (as slideClip). */
export const SLIDE_STEP_SEC = 0.1;

/**
 * Slides [span] by [deltaSec] (from where the drag began) along its video
 * in 0.1 s steps, same length, stopping at [bounds] (the video's ends and
 * its neighbours). [blocked]: the finger went past a stop.
 */
export function slideSpan(
  span: Span,
  deltaSec: number,
  bounds: { lo: number; hi: number },
): Span & { blocked: boolean } {
  'worklet';
  const length = span.outSec - span.inSec;
  const wanted =
    Math.round((span.inSec + deltaSec) / SLIDE_STEP_SEC) * SLIDE_STEP_SEC;
  const hi = Math.max(bounds.lo, bounds.hi - length);
  const inSec = Math.min(Math.max(bounds.lo, wanted), hi);
  return {
    inSec: round3(inSec),
    outSec: round3(inSec + length),
    blocked: Math.abs(wanted - inSec) > SLIDE_STEP_SEC / 2,
  };
}

/**
 * True when dragging [edge] by [deltaSec] asks for more than [dragEdge]
 * can give: past a neighbour or a video end, or shorter than one step.
 */
export function edgeBlocked(
  span: Span,
  edge: 'start' | 'end',
  deltaSec: number,
  stepSec: number,
  bounds: { lo: number; hi: number },
): boolean {
  'worklet';
  const length = span.outSec - span.inSec;
  const wanted = edge === 'start' ? length - deltaSec : length + deltaSec;
  const room =
    edge === 'start' ? span.outSec - bounds.lo : bounds.hi - span.inSec;
  return wanted > room + stepSec / 2 || wanted < stepSec / 2;
}

/** The best part of a source, as Find best part shows it. */
export type BestPart = Span & { reasons: Reason[]; faceCount: number };

/**
 * The best-scoring window of [signals] for the edit's style, as a part
 * [lengthSec] long with its peak ~35 % in, inside [bounds]. Null when no
 * window scores above the selection's floor or none fits.
 */
export function bestPart(
  signals: ClipSignals,
  preset: Preset,
  lengthSec: number,
  bounds: { lo: number; hi: number },
  mode: EditingMode = 'standard',
): BestPart | null {
  if (bounds.hi - bounds.lo < lengthSec - 1e-6) return null;
  const windows = scoreClip(signalsForMode(signals, mode), preset)
    .filter(w => w.score > MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.startSec - b.startSec);
  for (const w of windows) {
    const peak = peakTime(signals, w.startSec, w.endSec);
    const inSec = Math.min(
      Math.max(bounds.lo, peak - PEAK_POSITION * lengthSec),
      bounds.hi - lengthSec,
    );
    // The window must still be (mostly) inside the part.
    if (inSec > w.endSec || inSec + lengthSec < w.startSec) continue;
    return {
      inSec: round3(inSec),
      outSec: round3(inSec + lengthSec),
      reasons: w.reasons,
      faceCount: w.faceCount ?? 0,
    };
  }
  return null;
}

/**
 * Keep: clip [index] uses [span] of its source (whole steps of the grid),
 * counted as the user's; the edit is re-laid so cuts stay on the grid.
 */
export function setClipRange(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  span: Span,
): TimelineClip[] {
  const clip = clips[index];
  if (!clip) return [...clips];
  const beatSec = beatSecOf(grid);
  // Edit seconds of that footage at the clip's speed, in whole steps.
  const beats = Math.max(
    1,
    Math.round((span.outSec - span.inSec) / speedOf(clip) / beatSec),
  );
  const next = clips.map((c, i) =>
    i === index
      ? {
          ...c,
          inSec: round3(span.inSec),
          outSec: round3(span.outSec),
          beatCount: beats,
          origin: 'user' as const,
        }
      : c,
  );
  return relayout(next, grid);
}

/**
 * Cut on the beat on / off (Video settings): the clips move from one grid
 * to the other — the music's beats or 0.1 s steps. Every clip keeps its
 * in-point and the length closest to the one it had; transitions and
 * effects keep their seconds as near as the new grid allows.
 */
export function regrid(
  clips: readonly TimelineClip[],
  from: readonly number[],
  to: readonly number[],
): TimelineClip[] {
  const oldBeat = beatSecOf(from);
  const newBeat = beatSecOf(to);
  const steps = (beats: number): number =>
    Math.max(1, Math.round((beats * oldBeat) / newBeat));
  const moved = clips.map(c => {
    const next: TimelineClip = {
      ...c,
      beatCount: Math.max(1, Math.round(editSecOf(c) / newBeat)),
    };
    const t = c.transitionOut;
    if (t && t.beats > 0) {
      next.transitionOut = { ...t, beats: steps(t.beats) };
    }
    if (c.effects?.length) {
      next.effects = c.effects.map(e => ({
        ...e,
        startBeat: Math.round((e.startBeat * oldBeat) / newBeat),
        beats: steps(e.beats),
      }));
    }
    return next;
  });
  return relayout(moved, to);
}

/**
 * The grid an edit's cuts sit on: the music's beats from its start, or
 * 0.1 s steps for a long video or when Cut on the beat is off.
 */
export function gridFor(
  track: Track,
  musicStartSec: number,
  free: boolean,
): number[] {
  return free ? [...FREE_GRID] : editGrid(track, musicStartSec);
}

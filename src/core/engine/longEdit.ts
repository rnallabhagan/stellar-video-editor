import type { Track } from '../types/music';
import type { ClipSignals } from '../types/signals';
import type { Timeline, TimelineClip } from '../types/timeline';
import { TIMELINE_DEFAULTS, TIMELINE_VERSION } from '../types/timeline';
import { musicStartOf } from './beats';
import { relayout } from './edit';
import { isPhotoUri } from './photos';

/**
 * Long edits (YouTube / talking head, 2026-11-22): every picked clip whole,
 * in the order picked, no music, cuts anywhere. Pure.
 *
 * Free cuts reuse the beat engine with a grid of 0.1 s "beats" (FREE_GRID):
 * trims, splits and re-layouts then work in 0.1 s steps.
 */

/** Step of a free (unsnapped) cut, seconds. */
export const FREE_STEP_SEC = 0.1;
/** A grid of FREE_STEP_SEC beats (spanSec extends it past its end). */
export const FREE_GRID: readonly number[] = [0, FREE_STEP_SEC];
/** How long a photo shows in a long edit, seconds. */
export const LONG_PHOTO_SEC = 5;

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** The whole of each picked clip, back to back, in [signals] order. */
export function buildLongTimeline(
  signals: readonly ClipSignals[],
  track: Track,
): { timeline: Timeline; durationSec: number } {
  const clips: TimelineClip[] = signals.map((s, i) => {
    const photo = isPhotoUri(s.uri);
    // Whole free steps, never past the end of the source.
    const outSec =
      Math.floor(
        (photo ? Math.min(LONG_PHOTO_SEC, s.durationSec) : s.durationSec) /
          FREE_STEP_SEC +
          1e-6,
      ) * FREE_STEP_SEC;
    return {
      id: `${i}-0`,
      uri: s.uri,
      inSec: 0,
      outSec: round3(outSec),
      reasons: [],
      score: 0,
      origin: 'user',
      sourceDurationSec: round3(s.durationSec),
      ...(photo ? { kind: 'photo' as const } : {}),
    };
  });
  const laid = relayout(clips, FREE_GRID);
  const timeline: Timeline = {
    version: TIMELINE_VERSION,
    mode: 'long',
    snapToBeat: false,
    clips: laid,
    music: {
      trackId: track.id,
      uri: track.audioUri,
      startSec: musicStartOf(track),
      gainDb: TIMELINE_DEFAULTS.musicGainDb,
      off: true,
    },
    targetDurationSec: 60,
    keepOriginalAudio: true,
    originalGainDb: TIMELINE_DEFAULTS.originalGainDb,
    fadeOutSec: 0,
    aspect: TIMELINE_DEFAULTS.aspect,
    themeId: null,
    overlays: [],
    markers: [],
  };
  return {
    timeline,
    durationSec: laid.reduce((sum, c) => sum + c.outSec - c.inSec, 0),
  };
}

/**
 * [track] with a FREE_STEP_SEC grid from its first downbeat in place of its
 * beats, so the auto edit (placeOnBeats) cuts anywhere in 0.1 s steps: the
 * first edit in Standard mode, which doesn't snap to the beat.
 */
export function freeTrack(track: Track): Track {
  const start = musicStartOf(track);
  const steps = Math.floor((track.durationSec - start) / FREE_STEP_SEC + 1e-6);
  const beats = Array.from({ length: steps + 1 }, (_, i) =>
    round3(start + i * FREE_STEP_SEC),
  );
  return { ...track, beats, downbeats: beats };
}

/** Whether cuts land on the music's beats (the reel) or anywhere. */
export const snapsToBeat = (t: Pick<Timeline, 'snapToBeat'>): boolean =>
  t.snapToBeat !== false;

// ── Pauses ───────────────────────────────────────────────────────────────

export type PauseOptions = {
  /** Quieter than this (RMS, dBFS) counts as a pause. */
  thresholdDb: number;
  /** Only pauses at least this long are cut, seconds. */
  minPauseSec: number;
  /** Silence kept next to each cut so words aren't clipped, seconds. */
  padSec: number;
};

export const DEFAULT_PAUSE_OPTIONS: PauseOptions = {
  thresholdDb: -38,
  minPauseSec: 0.6,
  padSec: 0.15,
};
/** Range of the threshold slider, dBFS. */
export const PAUSE_THRESHOLD_RANGE = { min: -55, max: -25 } as const;

type Span = { inSec: number; outSec: number };

const stepUp = (x: number): number =>
  round3(Math.ceil(x / FREE_STEP_SEC - 1e-6) * FREE_STEP_SEC);
const stepDown = (x: number): number =>
  round3(Math.floor(x / FREE_STEP_SEC + 1e-6) * FREE_STEP_SEC);

export const toDb = (rms: number): number =>
  rms > 0 ? 20 * Math.log10(rms) : -120;

/**
 * Quiet stretches of [s] inside [from, to) at least minPauseSec long,
 * shrunk by padSec on sides that touch speech (a pause at the clip's edge
 * is cut right to the edge).
 */
export function findPauses(
  s: ClipSignals,
  from: number,
  to: number,
  opts: PauseOptions = DEFAULT_PAUSE_OPTIONS,
): Span[] {
  if (!s.hasAudio || s.audioTimes.length === 0) return [];
  const win = s.audioTimes.length > 1 ? s.audioTimes[1] - s.audioTimes[0] : 0.5;
  const quiet: Span[] = [];
  let start: number | null = null;
  s.audioTimes.forEach((t, i) => {
    const end = t + win;
    if (end <= from || t >= to) return;
    const silent = toDb(s.rms[i] ?? 0) < opts.thresholdDb;
    if (silent && start === null) start = Math.max(from, t);
    if (!silent && start !== null) {
      quiet.push({ inSec: start, outSec: Math.max(from, t) });
      start = null;
    }
  });
  if (start !== null) quiet.push({ inSec: start, outSec: to });
  const eps = 1e-6;
  return quiet
    .filter(q => q.outSec - q.inSec >= opts.minPauseSec - eps)
    .map(q => ({
      // Whole free steps, rounded towards the speech (never into it).
      inSec: q.inSec <= from + eps ? from : stepUp(q.inSec + opts.padSec),
      outSec: q.outSec >= to - eps ? to : stepDown(q.outSec - opts.padSec),
    }))
    .filter(q => q.outSec - q.inSec >= FREE_STEP_SEC - eps);
}

/** What is left of [from, to) after taking out [cuts] (sorted, inside). */
function keepSpans(from: number, to: number, cuts: readonly Span[]): Span[] {
  const keep: Span[] = [];
  let at = from;
  cuts.forEach(c => {
    if (c.inSec > at) keep.push({ inSec: at, outSec: c.inSec });
    at = Math.max(at, c.outSec);
  });
  if (to > at) keep.push({ inSec: at, outSec: to });
  return keep.filter(k => k.outSec - k.inSec >= 2 * FREE_STEP_SEC - 1e-6);
}

/** Result of removing pauses: the new clips and the seconds taken out. */
export type PauseCut = {
  clips: TimelineClip[];
  removedSec: number;
  cuts: number;
};

/**
 * Cuts the pauses out of every video clip (photos and clips without
 * sound stay whole). A clip becomes one clip per stretch of speech; the
 * first keeps its id, the others get `<id>-p<n>`. A transition stays on
 * the last piece. [jumpZoom]: every other piece of a clip is pushed in a
 * little (Fill + crop), so the jump cut reads as a camera change.
 */
export function removePauses(
  clips: readonly TimelineClip[],
  signals: readonly ClipSignals[],
  opts: PauseOptions = DEFAULT_PAUSE_OPTIONS,
  jumpZoom = false,
): PauseCut {
  let removedSec = 0;
  let cuts = 0;
  const out: TimelineClip[] = [];
  clips.forEach(clip => {
    const s = signals.find(x => x.uri === clip.uri);
    const speed = clip.speed ?? 1;
    const pauses =
      s && clip.kind !== 'photo'
        ? findPauses(s, clip.inSec, clip.outSec, opts)
        : [];
    if (pauses.length === 0) {
      out.push(clip);
      return;
    }
    const keep = keepSpans(clip.inSec, clip.outSec, pauses);
    if (keep.length === 0) {
      out.push(clip); // all quiet: leave it for the user to decide
      return;
    }
    const kept = keep.reduce((sum, k) => sum + k.outSec - k.inSec, 0);
    removedSec += (clip.outSec - clip.inSec - kept) / speed;
    cuts += pauses.length;
    keep.forEach((k, n) => {
      const piece: TimelineClip = {
        ...clip,
        id: n === 0 ? clip.id : `${clip.id}-p${n}`,
        inSec: round3(k.inSec),
        outSec: round3(k.outSec),
        origin: 'user',
      };
      delete piece.beatCount;
      if (n < keep.length - 1) delete piece.transitionOut;
      if (jumpZoom && n % 2 === 1 && !piece.crop) {
        piece.crop = JUMP_ZOOM_CROP;
      }
      out.push(piece);
    });
  });
  return {
    clips: relayout(out, FREE_GRID),
    removedSec: round3(removedSec),
    cuts,
  };
}

/** Push-in for alternate jump-cut pieces: the middle 88 % of the frame. */
export const JUMP_ZOOM_CROP = { x: 0.06, y: 0.06, w: 0.88, h: 0.88 } as const;

// ── Quick actions ────────────────────────────────────────────────────────

/**
 * Ripple trim: removes the part of clip [index] before (side 'start') or
 * after ('end') [atSec] seconds into it; everything after closes up.
 * Null when it would leave less than two free steps.
 */
export function trimToPlayhead(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  atSec: number,
  side: 'start' | 'end',
): TimelineClip[] | null {
  const clip = clips[index];
  if (!clip) return null;
  const speed = clip.speed ?? 1;
  const at = clip.inSec + atSec * speed;
  const min = 2 * FREE_STEP_SEC * speed;
  if (at - clip.inSec < min - 1e-6 || clip.outSec - at < min - 1e-6) {
    return null;
  }
  const next = clips.map((c, i) => {
    if (i !== index) return c;
    const t: TimelineClip =
      side === 'start'
        ? { ...c, inSec: round3(at), origin: 'user' }
        : { ...c, outSec: round3(at), origin: 'user' };
    delete t.beatCount;
    return t;
  });
  return relayout(next, grid, side === 'start' ? index : null);
}

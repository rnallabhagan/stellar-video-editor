import type {
  Pick,
  Preset,
  ScoredClip,
  ScoredWindow,
  Selection,
} from '../types/engine';
import type { ClipSignals } from '../types/signals';
import type { ClipOrder } from '../types/timeline';
import { isPhotoUri, PHOTO_SCORE } from './photos';
import { median } from './stats';

/** Clips shorter than this are skipped (§8). */
export const MIN_CLIP_SEC = 2;

/** Most videos one edit can use (§1: import 1–20 videos). */
export const MAX_CLIPS = 20;
/** Picks from the same video must start at least this far apart (§9.5.3). */
export const SUPPRESS_SEC = 4;
/** Windows scoring at or below this are never picked (§9.5.6). */
export const MIN_SCORE = 0.15;
/** A cut further than this inside a window splits two shots (§9.5.5). */
export const CUT_MARGIN_SEC = 0.5;

/** §9.5.1: number of clips the edit needs. At least 1. */
export function slotsFor(targetSec: number, preset: Preset): number {
  return Math.max(1, Math.round(targetSec / preset.avgClipSec));
}

/**
 * How much good footage a video has: the sum of its windows' scores above
 * MIN_SCORE (1 s stride, so it grows with length and with score density).
 */
export function sourceWeight(windows: readonly ScoredWindow[]): number {
  return windows.reduce((sum, w) => sum + Math.max(0, w.score - MIN_SCORE), 0);
}

/**
 * §9.5.4: most picks each video may contribute — 1.5 × slots shared out by
 * [sourceWeight], at least 1. Long, lively videos give more; a short or weak
 * one gives one (or none when nothing clears MIN_SCORE).
 */
export function capsPerSource(
  slots: number,
  weights: readonly number[],
): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map(w =>
    total > 0 ? Math.max(1, Math.ceil((1.5 * slots * w) / total)) : 1,
  );
}

/**
 * A peak must exceed the clip's typical (median) level by this factor plus
 * this margin to count as "standing out" — steady background noise or
 * constant motion has no meaningful peak.
 */
const PEAK_FACTOR = 1.3;
const PEAK_MARGIN = 0.02;

/**
 * The key instant inside [start, end): the loudest audio peak if it stands
 * out from the clip's usual level; else the frame with most motion if that
 * stands out; else the middle of the window.
 */
export function peakTime(s: ClipSignals, start: number, end: number): number {
  return (
    (s.hasAudio ? standoutPeak(s.audioTimes, s.peak, start, end) : null) ??
    standoutPeak(s.frameTimes, s.motion, start, end) ??
    (start + end) / 2
  );
}

/** Time of the largest value in [start, end) if it stands out, else null. */
function standoutPeak(
  times: readonly number[],
  values: readonly number[],
  start: number,
  end: number,
): number | null {
  let bestT: number | null = null;
  let bestV = -Infinity;
  for (let i = 0; i < Math.min(times.length, values.length); i++) {
    if (times[i] >= start && times[i] < end && values[i] > bestV) {
      bestV = values[i];
      bestT = times[i];
    }
  }
  const typical = median(values.slice(0, times.length)) ?? 0;
  return bestT !== null && bestV > typical * PEAK_FACTOR + PEAK_MARGIN
    ? bestT
    : null;
}

/**
 * §9.5.5: if a scene cut splits the window (more than 0.5 s on both sides),
 * keep only the shot that contains the peak — the window is moved to start
 * (or end) at the cut, staying inside the source.
 */
export function avoidCut(
  w: { startSec: number; endSec: number; sceneCuts: number[] },
  peakSec: number,
  durationSec: number,
): { startSec: number; endSec: number; shifted: boolean } {
  const length = w.endSec - w.startSec;
  const cut = w.sceneCuts.find(
    c => c - w.startSec > CUT_MARGIN_SEC && w.endSec - c > CUT_MARGIN_SEC,
  );
  if (cut === undefined) {
    return { startSec: w.startSec, endSec: w.endSec, shifted: false };
  }
  if (peakSec >= cut) {
    const end = Math.min(cut + length, durationSec);
    return {
      startSec: end - length < cut ? cut : end - length,
      endSec: end,
      shifted: true,
    };
  }
  const start = Math.max(cut - length, 0);
  return {
    startSec: start,
    endSec: start + length > cut ? cut : start + length,
    shifted: true,
  };
}

/**
 * §9.5: greedy best-first selection across all clips.
 * [clips] must already be scored with the same preset.
 */
export function selectMoments(
  clips: readonly ScoredClip[],
  preset: Preset,
  targetSec: number,
  order: ClipOrder = 'date',
): Selection {
  const skipped: Selection['skipped'] = [];
  const usable: { clip: ScoredClip; clipIndex: number }[] = [];
  const photos: { clip: ScoredClip; clipIndex: number }[] = [];
  clips.forEach((clip, clipIndex) => {
    if (isPhotoUri(clip.signals.uri)) {
      photos.push({ clip, clipIndex });
    } else if (clip.signals.durationSec < MIN_CLIP_SEC) {
      skipped.push({ uri: clip.signals.uri, reason: 'too_short' });
    } else {
      usable.push({ clip, clipIndex });
    }
  });

  // Every picked photo and video gets at least one slot (QA 2026-12-03: 20
  // picks at 30 s gave 12 slots, so 8 picks vanished by score). More picks
  // than slots → more, shorter clips in the same length (`clipSec`).
  // Clips never go under 1 s (engine/edit MIN_EDIT_CLIP_SEC; edit imports
  // this file): past that the edit runs longer than asked (20 picks at 15 s).
  const withWindows = usable.filter(({ clip }) => clip.windows.length > 0);
  const covered = photos.length + withWindows.length;
  const aimSec = Math.max(targetSec, covered * 1);
  const allSlots = Math.max(slotsFor(aimSec, preset), covered);
  const clipSec = Math.min(preset.avgClipSec, aimSec / allSlots);
  const photoPicks = photos.map(({ clip, clipIndex }) =>
    photoPick(clip, clipIndex, clipSec),
  );
  const slots = allSlots - photoPicks.length;
  const caps = capsPerSource(
    slots,
    usable.map(({ clip }) => sourceWeight(clip.windows)),
  );
  const capOf = new Map(usable.map(({ clipIndex }, i) => [clipIndex, caps[i]]));

  // Best first. Ties: earlier clip, then earlier window, so results are stable.
  const candidates = usable
    .flatMap(({ clip, clipIndex }) =>
      clip.windows.map(w => ({ w, clip, clipIndex })),
    )
    .sort(
      (a, b) =>
        b.w.score - a.w.score ||
        a.clipIndex - b.clipIndex ||
        a.w.startSec - b.w.startSec,
    );

  const picks: Pick[] = [...photoPicks];
  const perSource = new Map<number, ScoredWindow[]>();

  // Coverage first: each video's best window, even under the floor (the user
  // picked it). Candidates are best-first, so the first seen per video wins.
  for (const { w, clip, clipIndex } of candidates) {
    if (perSource.has(clipIndex)) continue;
    perSource.set(clipIndex, [w]);
    picks.push(toPick(w, clip, clipIndex));
  }

  for (const { w, clip, clipIndex } of candidates) {
    if (picks.length >= allSlots || w.score <= MIN_SCORE) break;
    const fromSource = perSource.get(clipIndex) ?? [];
    if (fromSource.length >= (capOf.get(clipIndex) ?? 1)) continue;
    if (
      fromSource.some(p => Math.abs(p.startSec - w.startSec) < SUPPRESS_SEC)
    ) {
      continue;
    }
    fromSource.push(w);
    perSource.set(clipIndex, fromSource);
    picks.push(toPick(w, clip, clipIndex));
  }

  return {
    picks: orderForEdit(picks, order),
    // §9.5.7: not enough good footage → shorter edit, never repeated clips.
    targetSec: Math.min(aimSec, picks.length * clipSec),
    clipSec,
    skipped,
  };
}

/** A photo's one pick: from its start, one average clip long. */
function photoPick(clip: ScoredClip, clipIndex: number, clipSec: number): Pick {
  const s = clip.signals;
  const endSec = Math.min(s.durationSec, clipSec);
  const faces = Math.max(0, ...s.faceCount);
  return {
    uri: s.uri,
    clipIndex,
    startSec: 0,
    endSec,
    peakSec: endSec / 2,
    score: PHOTO_SCORE,
    reasons: faces > 0 ? ['faces'] : [],
    faceCount: faces,
    sourceDurationSec: s.durationSec,
    // The still video's date is when it was made (2 encodes run at once), so
    // it would shuffle photos; unknown keeps them in pick order instead.
    createdAtMs: null,
    shiftedToCut: false,
  };
}

function toPick(w: ScoredWindow, clip: ScoredClip, clipIndex: number): Pick {
  const s = clip.signals;
  const peakSec = peakTime(s, w.startSec, w.endSec);
  const span = avoidCut(w, peakSec, s.durationSec);
  return {
    uri: s.uri,
    clipIndex,
    startSec: span.startSec,
    endSec: span.endSec,
    peakSec: Math.min(Math.max(peakSec, span.startSec), span.endSec),
    score: w.score,
    reasons: w.reasons,
    faceCount: w.faceCount ?? 0,
    sourceDurationSec: s.durationSec,
    createdAtMs: s.createdAtMs,
    shiftedToCut: span.shifted,
  };
}

/**
 * §9.5.8: by filming time (unknown dates last, keeping input order), or in
 * input order when the order was given; then by in-point.
 */
function orderForEdit(picks: Pick[], order: ClipOrder): Pick[] {
  return [...picks].sort(
    (a, b) =>
      (order === 'date' ? byDate(a.createdAtMs, b.createdAtMs) : 0) ||
      a.clipIndex - b.clipIndex ||
      a.startSec - b.startSec,
  );
}

/** Earlier filming date first; unknown dates after every known one. */
function byDate(a: number | null, b: number | null): number {
  return (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER);
}

/**
 * Videos in the order a date-ordered edit puts them (§9.5.8): by filming
 * date, unknown dates last, otherwise as given. For lists shown before the
 * edit is made (web Chosen clips), so their numbers match the edit.
 */
export function sortByDateTaken<T>(
  items: readonly T[],
  dateOf: (item: T) => number | null,
): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => byDate(dateOf(a.item), dateOf(b.item)) || a.index - b.index)
    .map(x => x.item);
}

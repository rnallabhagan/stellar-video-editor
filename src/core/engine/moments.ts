import type { Preset } from '../types/engine';
import type { ClipSignals } from '../types/signals';
import type { Reason, TimelineClip } from '../types/timeline';
import { PEAK_POSITION } from './beats';
import { MIN_EDIT_CLIP_SEC, beatSecOf, relayout } from './edit';
import { isPhotoUri, PHOTO_SCORE } from './photos';
import { scoreClip, signalsForMode } from './score';
import type { EditingMode } from '../state/features';
import { MIN_CLIP_SEC, MIN_SCORE, peakTime } from './select';

/**
 * Moments (owner's design, 2026-11-24): every moment Stellar found in each
 * picked video — the ones in the edit and the ones it found but left out
 * ("spares") — so the user can keep, drop or swap them without trimming.
 * Pure helpers; the screen keeps the draft.
 */

/** A moment found in a video but not in the edit. */
export type Spare = {
  /** Also the clip id when it is kept. */
  id: string;
  uri: string;
  inSec: number;
  outSec: number;
  score: number;
  reasons: Reason[];
  faceCount?: number;
  sourceDurationSec: number;
  /** In the edit until the user dropped it (else the edit was full). */
  dropped: boolean;
};

type Span = { inSec: number; outSec: number };

/** Spares shown per video (besides the moments in the edit). */
export const SPARES_PER_VIDEO = 4;

const round3 = (x: number): number => Math.round(x * 1000) / 1000;
const overlaps = (a: Span, b: Span): boolean =>
  a.inSec < b.outSec - 1e-6 && a.outSec > b.inSec + 1e-6;

/** Whole beats closest to [targetSec], at least MIN_EDIT_CLIP_SEC long. */
function beatsFor(targetSec: number, beatSec: number): number {
  const min = Math.ceil(MIN_EDIT_CLIP_SEC / beatSec - 1e-6);
  return Math.max(min, Math.round(targetSec / beatSec));
}

/**
 * The best windows of each video that the edit left out: scored with the
 * edit's style, above the selection's floor, one average moment long
 * (whole beats) with the peak ~35 % in, never overlapping a moment in the
 * edit, [taken] or each other. Best first, up to [perVideo] per video.
 */
export function findSpares(
  clips: readonly TimelineClip[],
  signals: readonly ClipSignals[],
  preset: Preset,
  grid: readonly number[],
  taken: readonly (Span & { uri: string })[] = [],
  perVideo = SPARES_PER_VIDEO,
  mode: EditingMode = 'standard',
): Spare[] {
  const beatSec = beatSecOf(grid);
  const k = beatsFor(preset.avgClipSec, beatSec);
  return signals.flatMap(s => {
    if (isPhotoUri(s.uri) || s.durationSec < MIN_CLIP_SEC) return [];
    const length = Math.min(k * beatSec, s.durationSec);
    if (length < MIN_EDIT_CLIP_SEC - 1e-6) return [];
    const busy: Span[] = [
      ...clips.filter(c => c.uri === s.uri),
      ...taken.filter(t => t.uri === s.uri),
    ];
    const found: Spare[] = [];
    const windows = scoreClip(signalsForMode(s, mode), preset)
      .filter(w => w.score > MIN_SCORE)
      .sort((a, b) => b.score - a.score || a.startSec - b.startSec);
    for (const w of windows) {
      if (found.length >= perVideo) break;
      const peak = peakTime(s, w.startSec, w.endSec);
      const inSec = round3(
        Math.min(
          Math.max(0, peak - PEAK_POSITION * length),
          s.durationSec - length,
        ),
      );
      const span = { inSec, outSec: round3(inSec + length) };
      if ([...busy, ...found].some(b => overlaps(b, span))) continue;
      found.push({
        id: `m${Math.abs(hash(s.uri)).toString(36)}-${Math.round(
          inSec * 1000,
        )}`,
        uri: s.uri,
        ...span,
        score: Math.round(w.score * 1000) / 1000,
        reasons: w.reasons,
        faceCount: w.faceCount ?? 0,
        sourceDurationSec: s.durationSec,
        dropped: false,
      });
    }
    return found.sort((a, b) => a.inSec - b.inSec);
  });
}

/**
 * A photo added to the edit (Add clips): from its start, one average moment
 * long in whole beats, like the auto edit's photo slot. Photos have no
 * scored windows, so `findSpares` never offers them.
 */
export function photoSpare(
  s: ClipSignals,
  preset: Preset,
  grid: readonly number[],
): Spare {
  const beatSec = beatSecOf(grid);
  const outSec = round3(
    Math.min(beatsFor(preset.avgClipSec, beatSec) * beatSec, s.durationSec),
  );
  return {
    id: `m${Math.abs(hash(s.uri)).toString(36)}-0`,
    uri: s.uri,
    inSec: 0,
    outSec,
    score: PHOTO_SCORE,
    reasons: [],
    faceCount: 0,
    sourceDurationSec: s.durationSec,
    dropped: false,
  };
}

/** Small stable string hash (ids only). */
function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 2147483647;
  }
  return h;
}

/**
 * Where a kept spare goes in the edit: after the last moment of its video
 * that starts earlier, else before its video's first one; a video with no
 * moment left goes after the videos picked before it ([order] = pick order).
 */
export function insertIndex(
  clips: readonly TimelineClip[],
  spare: Span & { uri: string },
  order: readonly string[],
): number {
  const same = clips
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.uri === spare.uri);
  if (same.length > 0) {
    const before = same.filter(({ c }) => c.inSec < spare.inSec);
    return before.length > 0 ? before[before.length - 1].i + 1 : same[0].i;
  }
  const rank = (uri: string): number => {
    const r = order.indexOf(uri);
    return r < 0 ? order.length : r;
  };
  const mine = rank(spare.uri);
  let at = 0;
  clips.forEach((c, i) => {
    if (rank(c.uri) <= mine) at = i + 1;
  });
  return at;
}

/**
 * Keep: puts [spare] into the edit as the user's moment (whole beats, cuts
 * stay on the beat). Returns the new clips and the kept clip's index.
 */
export function keepSpare(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  spare: Spare,
  order: readonly string[],
): { clips: TimelineClip[]; index: number } {
  const beatSec = beatSecOf(grid);
  const beats = Math.max(
    1,
    Math.round((spare.outSec - spare.inSec) / beatSec - 1e-6),
  );
  const clip: TimelineClip = {
    id: spare.id,
    uri: spare.uri,
    inSec: spare.inSec,
    outSec: spare.outSec,
    reasons: spare.reasons,
    score: spare.score,
    faceCount: spare.faceCount,
    beatCount: beats,
    sourceDurationSec: spare.sourceDurationSec,
    origin: 'user',
    ...(isPhotoUri(spare.uri) ? { kind: 'photo' as const } : {}),
  };
  const at = insertIndex(clips, spare, order);
  const next = [...clips];
  next.splice(at, 0, clip);
  return { clips: relayout(next, grid), index: at };
}

/**
 * Trim's dashed boxes for one video: the parts the user deleted there (while
 * nothing in the edit covers them) and the best others found, [perVideo] in
 * all at most (deleted ones first). [signals] missing: only the deleted ones.
 */
export function trimSpares(
  clips: readonly TimelineClip[],
  signals: ClipSignals | undefined,
  preset: Preset,
  grid: readonly number[],
  deleted: readonly Spare[],
  perVideo = SPARES_PER_VIDEO,
  mode: EditingMode = 'standard',
): Spare[] {
  const kept = deleted.filter(
    d => !clips.some(c => c.id === d.id || (c.uri === d.uri && overlaps(c, d))),
  );
  const found = signals
    ? findSpares(
        clips,
        [signals],
        preset,
        grid,
        kept,
        Math.max(0, perVideo - kept.length),
        mode,
      )
    : [];
  return [...kept, ...found].sort((a, b) => a.inSec - b.inSec);
}

/** "Add part here" with Cut on the beat off: about this long, seconds. */
export const ADD_PART_FREE_SEC = 2;

/**
 * Add part here (Trim, owner 2026-12-02): a new part of video [uri] starting
 * at source second [atSec], one beat long (about 2 s in 0.1 s steps when Cut
 * on the beat is off, [snap] false). It is pulled back or shortened so it
 * stays in the gap between its video's other parts and inside the video.
 * It goes into the edit by filming order, marked yours. Null when [atSec]
 * is inside a part or the gap is shorter than one step.
 */
export function addPartAt(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  uri: string,
  atSec: number,
  sourceSec: number,
  order: readonly string[],
  snap: boolean,
): { clips: TimelineClip[]; index: number } | null {
  const step = beatSecOf(grid);
  if (!(step > 0) || atSec < 0 || atSec >= sourceSec) return null;
  let lo = 0;
  let hi = sourceSec;
  for (const c of clips) {
    if (c.uri !== uri) continue;
    if (c.inSec - 1e-6 <= atSec && atSec < c.outSec - 1e-6) return null;
    if (c.outSec <= atSec + 1e-6) lo = Math.max(lo, c.outSec);
    else hi = Math.min(hi, c.inSec);
  }
  const wanted = snap ? 1 : Math.max(1, Math.round(ADD_PART_FREE_SEC / step));
  const steps = Math.min(wanted, Math.floor((hi - lo) / step + 1e-6));
  if (steps < 1) return null;
  const length = steps * step;
  const inSec = round3(Math.max(lo, Math.min(atSec, hi - length)));
  let id = `p${Math.abs(hash(uri)).toString(36)}-${Math.round(inSec * 1000)}`;
  while (clips.some(c => c.id === id)) id += 'x';
  return keepSpare(
    clips,
    grid,
    {
      id,
      uri,
      inSec,
      outSec: round3(inSec + length),
      score: 0,
      reasons: [],
      faceCount: 0,
      sourceDurationSec: sourceSec,
      dropped: false,
    },
    order,
  );
}

/**
 * Drop: takes clip [index] out of the edit and returns it as a spare (so it
 * can be kept again). Null when it is the edit's last moment.
 */
export function dropMoment(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
): { clips: TimelineClip[]; spare: Spare } | null {
  const clip = clips[index];
  if (!clip || clips.length <= 1) return null;
  return {
    clips: relayout(
      clips.filter((_, i) => i !== index),
      grid,
    ),
    spare: {
      id: clip.id,
      uri: clip.uri,
      inSec: clip.inSec,
      outSec: clip.outSec,
      score: clip.score,
      reasons: clip.reasons,
      faceCount: clip.faceCount,
      sourceDurationSec: clip.sourceDurationSec ?? clip.outSec,
      dropped: true,
    },
  };
}

/** Reason chips on a moment card: like ones merged (design: Motion, Audio peak…). */
export type MomentChip = 'audio' | 'motion' | 'faces' | 'sharp' | 'scenic';

const CHIP_OF: Record<Reason, MomentChip> = {
  loud: 'audio',
  cheer_peak: 'audio',
  motion: 'motion',
  motion_spike: 'motion',
  faces: 'faces',
  smiles: 'faces',
  sharp: 'sharp',
  scenic: 'scenic',
};

/** The card's chips for [reasons], in a fixed order, no repeats. */
export function chipsOf(reasons: readonly Reason[]): MomentChip[] {
  const order: MomentChip[] = ['motion', 'audio', 'faces', 'sharp', 'scenic'];
  const have = new Set(reasons.map(r => CHIP_OF[r]));
  return order.filter(c => have.has(c));
}

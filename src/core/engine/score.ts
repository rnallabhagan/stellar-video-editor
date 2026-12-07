import type { EditingMode } from '../state/features';
import type {
  Components,
  NormalizedWindow,
  Preset,
  ScoredWindow,
  Weights,
} from '../types/engine';
import type { ClipSignals } from '../types/signals';
import type { Reason } from '../types/timeline';
import { NEUTRAL, normalizeWindows } from './normalize';
import { buildWindows } from './windows';
import { coarseAudio } from './audio';

/** Mean brightness below this is "dark"; above BRIGHT_MAX is blown out. */
const DARK_MAX = 35;
const BRIGHT_MAX = 225;
/** Below this normalized sharpness the window is "blurry" (score × 0.4). */
const BLURRY_BELOW = 0.15;
/** A component this high earns its reason chip (§9.5). */
const REASON_MIN = 0.7;
/**
 * "Scenic" also needs a calm shot. Judged on RAW motion (mean luma change
 * per pixel, 0–1): per-clip normalization can't tell a calm clip from a busy
 * one, because a steadily calm clip normalizes to the neutral 0.5.
 * ~0.04 ≈ a still or slowly panning shot.
 */
const CALM_MOTION_RAW = 0.04;
/** Fallback when raw motion is unknown: normalized motion below this. */
const CALM_BELOW = 0.3;

/**
 * Exposure 0–1: 1 − fraction of crushed/blown pixels; 0 when the shot is
 * too dark or too bright overall. Unknown brightness → neutral.
 */
export function exposureOk(
  brightness: number | null,
  clipped: number | null,
): number {
  if (brightness === null) return NEUTRAL;
  if (brightness < DARK_MAX || brightness > BRIGHT_MAX) return 0;
  return Math.max(0, 1 - (clipped ?? 0));
}

/**
 * The four components of §9.3. [hasFaces] false = faces were never looked
 * for (Standard editing mode): faces is null and its weight is shared out,
 * like audio for a silent clip.
 */
export function components(
  w: NormalizedWindow,
  hasAudio: boolean,
  hasFaces = true,
): Components {
  const smile = Math.max(0, w.smile ?? 0); // −1 (no face) → 0
  const hasFace = (w.faceCount ?? 0) >= 1 ? 1 : 0;
  return {
    audio: hasAudio ? 0.6 * w.rmsN + 0.4 * w.peakN : null,
    motion: w.motionN,
    faces: hasFaces
      ? Math.min(1, 0.5 * w.faceAreaN + 0.3 * hasFace + 0.2 * smile)
      : null,
    quality: 0.6 * w.blurN + 0.4 * exposureOk(w.brightness, w.clipped),
  };
}

/**
 * Weighted sum. A missing component (no audio; faces not looked for) gives
 * its weight to the others in proportion, so it never drags a score down.
 */
export function weightedSum(c: Components, weights: Weights): number {
  const parts: [number | null, number][] = [
    [c.audio, weights.audio],
    [c.motion, weights.motion],
    [c.faces, weights.faces],
    [c.quality, weights.quality],
  ];
  let sum = 0;
  let total = 0;
  for (const [value, weight] of parts) {
    if (value === null) continue;
    sum += weight * value;
    total += weight;
  }
  return total <= 0 ? 0 : sum / total;
}

/** Final score with the blur and darkness penalties of §9.3. */
export function windowScore(
  w: NormalizedWindow,
  c: Components,
  weights: Weights,
): number {
  const blurPenalty = w.blurN < BLURRY_BELOW ? 0.4 : 1;
  const darkPenalty =
    w.brightness !== null && w.brightness < DARK_MAX ? 0.5 : 1;
  return weightedSum(c, weights) * blurPenalty * darkPenalty;
}

/** Clip-wide maxima, for the "peak of the clip" reasons. */
type ClipPeaks = { peak: number | null; motion: number | null };

/** Reason chips for one window (§9.5). */
export function reasonsFor(
  w: NormalizedWindow,
  c: Components,
  peaks: ClipPeaks,
): Reason[] {
  const reasons: Reason[] = [];
  const isClipMax = (v: number | null, m: number | null): boolean =>
    v !== null && m !== null && v === m;

  if (c.audio !== null) {
    if (isClipMax(w.peak, peaks.peak) && w.peakN >= REASON_MIN) {
      reasons.push('cheer_peak');
    } else if (c.audio >= REASON_MIN) {
      reasons.push('loud');
    }
  }
  if (isClipMax(w.motion, peaks.motion) && w.motionN >= REASON_MIN) {
    reasons.push('motion_spike');
  } else if (w.motionN >= REASON_MIN) {
    reasons.push('motion');
  }
  if (c.faces !== null) {
    if ((w.faceCount ?? 0) >= 1 && c.faces >= REASON_MIN) reasons.push('faces');
    if ((w.smile ?? 0) >= REASON_MIN) reasons.push('smiles');
  }
  if (w.blurN >= REASON_MIN) reasons.push('sharp');
  if (c.quality >= REASON_MIN && (w.faceCount ?? 0) === 0 && isCalm(w)) {
    reasons.push('scenic');
  }
  return reasons;
}

function isCalm(w: NormalizedWindow): boolean {
  return w.motion !== null
    ? w.motion < CALM_MOTION_RAW
    : w.motionN < CALM_BELOW;
}

const maxOf = (xs: (number | null)[]): number | null => {
  const present = xs.filter((x): x is number => x !== null);
  return present.length === 0 ? null : Math.max(...present);
};

/** Windows → normalize → components → score → reasons, for one clip. */
export function scoreClip(fine: ClipSignals, preset: Preset): ScoredWindow[] {
  const s = coarseAudio(fine);
  const windows = normalizeWindows(buildWindows(s));
  const peaks: ClipPeaks = {
    peak: maxOf(windows.map(w => w.peak)),
    motion: maxOf(windows.map(w => w.motion)),
  };
  const hasFaces = s.faceTimes.length > 0;
  return windows.map(w => {
    const c = components(w, s.hasAudio, hasFaces);
    return {
      ...w,
      components: c,
      score: windowScore(w, c, preset.weights),
      reasons: reasonsFor(w, c, peaks),
    };
  });
}

/**
 * [signals] as if faces were never looked for (Standard editing mode): an
 * analysis made in Advanced mode loses its faces, smiles and face centres,
 * so scoring, reasons and Fill focus use motion, sound and sharpness only.
 */
/**
 * [signals] as [mode] may rank them: Standard never ranks by faces, even
 * when an edit opened in Advanced still holds face data (patent screen §5).
 * Defaults to Standard, the safe side.
 */
export function signalsForMode(
  signals: ClipSignals,
  mode: EditingMode = 'standard',
): ClipSignals {
  return mode === 'advanced' ? signals : withoutFaces(signals);
}

export function withoutFaces(signals: ClipSignals): ClipSignals {
  const rest = { ...signals };
  delete rest.faceX;
  delete rest.faceY;
  return { ...rest, faceTimes: [], faceCount: [], faceArea: [], smile: [] };
}

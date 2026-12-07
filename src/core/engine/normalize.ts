import type { NormalizedWindow, WindowFeatures } from '../types/engine';
import { clamp, percentile } from './stats';

/** Score for "unknown" (no samples) and for a flat but present signal. */
export const NEUTRAL = 0.5;

/**
 * Builds a per-clip normalizer (§9.2): norm = clamp((x − p10)/(p95 − p10)).
 *
 * - Flat signal (p95 ≈ p10): NEUTRAL for every window, as the spec says…
 * - …unless it is flat at ~0, meaning the signal is absent (no faces, no
 *   sound, no motion): then 0, so absence never scores as "half present".
 * - Missing value (null): NEUTRAL.
 */
export function makeNormalizer(
  values: readonly (number | null)[],
): (x: number | null) => number {
  const present = values
    .filter((v): v is number => v !== null && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (present.length === 0) return () => NEUTRAL;

  const p10 = percentile(present, 10);
  const p95 = percentile(present, 95);
  const range = p95 - p10;
  const scale = Math.max(Math.abs(p10), Math.abs(p95));

  if (range <= FLAT_ABS || range < FLAT_REL * scale) {
    const absent = scale < FLAT_ABS;
    return x => (x === null ? NEUTRAL : absent ? 0 : NEUTRAL);
  }
  return x => (x === null ? NEUTRAL : clamp((x - p10) / range, 0, 1));
}

/** Normalizes each signal across all windows of ONE clip. */
export function normalizeWindows(
  windows: readonly WindowFeatures[],
): NormalizedWindow[] {
  const norm = (pick: (w: WindowFeatures) => number | null) =>
    makeNormalizer(windows.map(pick));
  const motion = norm(w => w.motion);
  const rms = norm(w => w.rms);
  const peak = norm(w => w.peak);
  const faceArea = norm(w => w.faceArea);
  const blur = norm(w => w.blur);

  return windows.map(w => ({
    ...w,
    motionN: motion(w.motion),
    rmsN: rms(w.rms),
    peakN: peak(w.peak),
    faceAreaN: faceArea(w.faceArea),
    blurN: blur(w.blur),
  }));
}

/** Range below this is flat (absolute). Also "≈ 0" for absent signals. */
const FLAT_ABS = 1e-6;
/** Range below 2 % of the signal's size is flat (relative). */
const FLAT_REL = 0.02;

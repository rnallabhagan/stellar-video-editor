import {
  MAX_SPEED,
  MIN_SPEED,
  clampSpeed,
  rampFractionAt,
  rampSpeedAt,
  rampTimeAt,
} from '../engine/speed';
import type { RampPoint } from '../types/timeline';

/**
 * The speed curve as drawn (Speed screen, phone and web): speeds on a log
 * scale from 0.1× (bottom) to 4× (top), so 0.5× and 2× sit the same
 * distance from 1×. Pure; the screens turn levels into pixels.
 */

const LOG_MIN = Math.log(MIN_SPEED);
const LOG_RANGE = Math.log(MAX_SPEED) - LOG_MIN;
/** Within this of 1× (log scale) a drag rests on 1×. */
export const ONE_DETENT = 0.07;
/** ↑ / ↓ change the selected point's speed by this factor. */
export const SPEED_KEY_STEP = 1.1;
/** One speed's choices (design: chips 0.25× … 4×). */
export const ONE_SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4] as const;

/** Height of [speed] on the curve: 0 = 0.1×, 1 = 4×. */
export function levelOf(speed: number): number {
  return (Math.log(clampSpeed(speed)) - LOG_MIN) / LOG_RANGE;
}

/** The speed at height [level] (0–1), resting on 1× when close. */
export function speedAtLevel(level: number): number {
  const log = LOG_MIN + Math.min(1, Math.max(0, level)) * LOG_RANGE;
  return Math.abs(log) < ONE_DETENT ? 1 : clampSpeed(Math.exp(log));
}

/** "0.3×", "1×", "3.2×" (design readouts: one decimal under 10). */
export function speedText(speed: number): string {
  const r = Math.round(speed * 10) / 10;
  return `${Number.isInteger(r) ? String(r) : r.toFixed(1)}×`;
}

/**
 * The selected point one key press faster ([dir] 1) or slower (−1):
 * ×1.1 per press, kept in range.
 */
export function nudgeSpeed(speed: number, dir: 1 | -1): number {
  const next = dir > 0 ? speed * SPEED_KEY_STEP : speed / SPEED_KEY_STEP;
  return Math.round(clampSpeed(next) * 1000) / 1000;
}

/**
 * Where the edit's beats fall along the clip's footage (0–1), for the
 * dashed lines: beat k is k beats into the clip's time on the edit.
 */
export function beatFractions(
  points: readonly RampPoint[],
  spanSec: number,
  beatSec: number | null,
): number[] {
  if (!beatSec || beatSec <= 0 || spanSec <= 0) return [];
  const playSec = rampTimeAt(points, spanSec, 1);
  const count = Math.max(0, Math.floor(playSec / beatSec - 1e-6));
  return Array.from({ length: count }, (_, k) =>
    rampFractionAt(points, spanSec, (k + 1) * beatSec),
  );
}

/** The curve sampled for drawing: [u, speed] pairs from 0 to 1. */
export function curveSamples(
  points: readonly RampPoint[],
  samples = 96,
): [number, number][] {
  return Array.from({ length: samples + 1 }, (_, i) => {
    const u = i / samples;
    return [u, rampSpeedAt(points, u)];
  });
}

/** The point nearest [u] along the curve, or null when none is within [reach]. */
export function pointNear(
  points: readonly RampPoint[],
  u: number,
  reach: number,
): number | null {
  let best: number | null = null;
  let gap = reach;
  points.forEach((p, i) => {
    const d = Math.abs(p.t - u);
    if (d <= gap) {
      gap = d;
      best = i;
    }
  });
  return best;
}

import type { RampPoint } from '../types/timeline';

/**
 * Clip speed (Phase 14): one speed, or a ramp of points eased on a log
 * scale (so 0.5× → 2× looks even) with a flat spot at each point. Pure.
 *
 * The curve is played as RAMP_STEPS equal pieces of the clip's source
 * range, each at the curve's speed in its middle. Those steps are the one
 * truth: the clip's length on the edit comes from them, and native plays
 * exactly them (timelineJson → `speedSteps`).
 */

export const MIN_SPEED = 0.1;
export const MAX_SPEED = 4;
/** Pieces a ramp is played in. */
export const RAMP_STEPS = 48;
/** Points on one ramp at most (design: tap to add). */
export const MAX_POINTS = 8;
/** Points closer than this (fraction of the clip) merge. */
export const MIN_GAP = 0.04;

export const clampSpeed = (s: number): number =>
  Math.min(MAX_SPEED, Math.max(MIN_SPEED, s));

const smooth = (u: number): number => u * u * (3 - 2 * u);

/** Points sorted, clamped, first at 0 and last at 1. */
export function normalizeRamp(points: readonly RampPoint[]): RampPoint[] {
  const sorted = [...points]
    .map(p => ({
      t: Math.min(1, Math.max(0, p.t)),
      speed: clampSpeed(p.speed),
    }))
    .sort((a, b) => a.t - b.t);
  if (sorted.length === 0) return [];
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first.t > 0) sorted.unshift({ t: 0, speed: first.speed });
  if (last.t < 1) sorted.push({ t: 1, speed: last.speed });
  return sorted;
}

/** Speed of the curve at [u] (0–1 of the clip). */
export function rampSpeedAt(points: readonly RampPoint[], u: number): number {
  if (points.length === 0) return 1;
  if (u <= points[0].t) return points[0].speed;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (u <= b.t) {
      const k = b.t > a.t ? smooth((u - a.t) / (b.t - a.t)) : 1;
      return Math.exp(
        Math.log(a.speed) + (Math.log(b.speed) - Math.log(a.speed)) * k,
      );
    }
  }
  return points[points.length - 1].speed;
}

/** The pieces a ramp plays in: [from, to) fractions of the clip and their speed. */
export function rampSteps(
  points: readonly RampPoint[],
): { from: number; to: number; speed: number }[] {
  return Array.from({ length: RAMP_STEPS }, (_, k) => {
    const from = k / RAMP_STEPS;
    const to = (k + 1) / RAMP_STEPS;
    return { from, to, speed: rampSpeedAt(points, (from + to) / 2) };
  });
}

/**
 * The one speed that gives a ramped clip the same length: its source span
 * divided by this is its time on the edit. Lets the beat layout treat a
 * ramp like any speed (cuts stay on beats by trimming the range).
 */
export function effectiveSpeed(points: readonly RampPoint[]): number {
  if (points.length === 0) return 1;
  const slowness = rampSteps(points).reduce(
    (sum, st) => sum + (st.to - st.from) / st.speed,
    0,
  );
  return 1 / slowness;
}

/** Seconds into the edit at fraction [u] of a ramped clip [spanSec] long in source. */
export function rampTimeAt(
  points: readonly RampPoint[],
  spanSec: number,
  u: number,
): number {
  let out = 0;
  for (const st of rampSteps(points)) {
    if (u <= st.from) break;
    out += ((Math.min(u, st.to) - st.from) * spanSec) / st.speed;
  }
  return out;
}

/** Fraction of the clip reached [sec] into its time on the edit (inverse of rampTimeAt). */
export function rampFractionAt(
  points: readonly RampPoint[],
  spanSec: number,
  sec: number,
): number {
  let left = sec;
  for (const st of rampSteps(points)) {
    const len = ((st.to - st.from) * spanSec) / st.speed;
    if (left <= len)
      return st.from + (st.to - st.from) * (len > 0 ? left / len : 0);
    left -= len;
  }
  return 1;
}

/** Adds a point at [t] on the curve (its speed there); null if too close or full. */
export function addRampPoint(
  points: readonly RampPoint[],
  t: number,
  speed: number = rampSpeedAt(points, t),
): RampPoint[] | null {
  if (points.length >= MAX_POINTS) return null;
  if (points.some(p => Math.abs(p.t - t) < MIN_GAP)) return null;
  return normalizeRamp([...points, { t, speed }]);
}

/**
 * Moves point [i]: speed anywhere in range; time between its neighbours
 * (end points only up and down).
 */
export function moveRampPoint(
  points: readonly RampPoint[],
  i: number,
  t: number,
  speed: number,
): RampPoint[] {
  const last = points.length - 1;
  return points.map((p, j) => {
    if (j !== i) return p;
    const lo = i === 0 ? 0 : (points[i - 1]?.t ?? 0) + MIN_GAP;
    const hi = i === last ? 1 : (points[i + 1]?.t ?? 1) - MIN_GAP;
    const at = i === 0 ? 0 : i === last ? 1 : Math.min(hi, Math.max(lo, t));
    return { t: at, speed: clampSpeed(speed) };
  });
}

/** Removes point [i]; end points stay (a ramp keeps its two ends). */
export function removeRampPoint(
  points: readonly RampPoint[],
  i: number,
): RampPoint[] {
  if (i <= 0 || i >= points.length - 1) return [...points];
  return points.filter((_, j) => j !== i);
}

/** A flat ramp at [speed] to start drawing from. */
export const flatRamp = (speed = 1): RampPoint[] => [
  { t: 0, speed: clampSpeed(speed) },
  { t: 1, speed: clampSpeed(speed) },
];

/** True when every point has the same speed (then it is just one speed). */
export const isFlat = (points: readonly RampPoint[]): boolean =>
  points.every(p => Math.abs(p.speed - (points[0]?.speed ?? 1)) < 1e-6);

/** The two halves of a ramp cut at fraction [u], each rescaled to 0–1. */
export function splitRamp(
  points: readonly RampPoint[],
  u: number,
): [RampPoint[], RampPoint[]] {
  const at = { t: u, speed: rampSpeedAt(points, u) };
  const left = [
    ...points.filter(p => p.t < u - 1e-9).map(p => ({ ...p, t: p.t / u })),
    { t: 1, speed: at.speed },
  ];
  const right = [
    { t: 0, speed: at.speed },
    ...points
      .filter(p => p.t > u + 1e-9)
      .map(p => ({ ...p, t: (p.t - u) / (1 - u) })),
  ];
  return [normalizeRamp(left), normalizeRamp(right)];
}

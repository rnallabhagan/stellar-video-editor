import type { ClipSpeed } from 'stellar-core/engine/clipTools';
import {
  MAX_POINTS,
  addRampPoint,
  moveRampPoint,
  removeRampPoint,
} from 'stellar-core/engine/speed';
import { nudgeSpeed } from 'stellar-core/editing/speedCurve';
import type { RampPoint, TimelineClip } from 'stellar-core/types/timeline';

/** A preset's id, or Custom (drawn by hand). */
export const CUSTOM = 'custom';

/** A new hand-drawn ramp: flat 1× with a point in the middle to pull. */
export const START_RAMP: readonly RampPoint[] = [
  { t: 0, speed: 1 },
  { t: 0.5, speed: 1 },
  { t: 1, speed: 1 },
];

/**
 * Speed's draft (web design 06): nothing changes in the edit until Apply.
 * The selected point lives apart (selecting doesn't change the video).
 */
export type SpeedDraft = {
  clipId: string;
  mode: 'one' | 'ramp';
  one: number;
  points: readonly RampPoint[];
  /** Which ramp shape was picked last; any drag makes it Custom. */
  preset: string;
  /** Snap ramps to beats (add-on only; on by default there). */
  snap: boolean;
};

/** The draft a clip opens with: its ramp, or its one speed. */
export function draftFor(clip: TimelineClip): SpeedDraft {
  return {
    clipId: clip.id,
    mode: clip.speedRamp ? 'ramp' : 'one',
    one: clip.speed ?? 1,
    points: clip.speedRamp ?? START_RAMP,
    preset: CUSTOM,
    snap: true,
  };
}

/** What Apply gives the clip. */
export const speedOf = (d: SpeedDraft): ClipSpeed =>
  d.mode === 'one' ? { speed: d.one } : { ramp: d.points };

/** The point selected when a ramp opens: the first inner one. */
export const firstPoint = (points: readonly RampPoint[]): number =>
  points.length > 2 ? 1 : 0;

/** A changed ramp: point [i] one ×1.1 step faster or slower. */
export function nudgePoint(
  points: readonly RampPoint[],
  i: number,
  dir: 1 | -1,
): RampPoint[] {
  const p = points[i];
  if (!p) return [...points];
  return moveRampPoint(points, i, p.t, nudgeSpeed(p.speed, dir));
}

/** Point [i] removed (not an end); the one before it is selected. */
export function removePoint(
  points: readonly RampPoint[],
  i: number,
): { points: RampPoint[]; selected: number } | null {
  if (i <= 0 || i >= points.length - 1) return null;
  return { points: removeRampPoint(points, i), selected: i - 1 };
}

/**
 * A point added on the curve at [u]: the new ramp and its index, or
 * 'full' / 'near' when it can't be added.
 */
export function addPoint(
  points: readonly RampPoint[],
  u: number,
): { points: RampPoint[]; selected: number } | 'full' | 'near' {
  if (points.length >= MAX_POINTS) return 'full';
  const added = addRampPoint(points, u);
  if (!added) return 'near';
  return {
    points: added,
    selected: added.findIndex(p => Math.abs(p.t - u) < 1e-9),
  };
}

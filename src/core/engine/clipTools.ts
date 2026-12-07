import type {
  Aspect,
  CropRect,
  Focus,
  RampPoint,
  Rotation,
  TimelineClip,
} from '../types/timeline';
import {
  clampSpeed,
  isFlat,
  normalizeRamp,
  rampFractionAt,
  splitRamp,
} from './speed';
import { beatsOf, beatSecOf, editSecOf, relayout } from './edit';
import { CENTRE, fillWindow } from './frame';

/**
 * Clip tools (Phase 14): split, duplicate, rotate, flip, volume. Pure; each
 * returns new clips laid on the beat grid, or null when it can't apply.
 */

/** [clip] without the fields [keys] (absent = default). */
function without(
  clip: TimelineClip,
  ...keys: (keyof TimelineClip)[]
): TimelineClip {
  const copy = { ...clip };
  keys.forEach(k => delete copy[k]);
  return copy;
}

/** A centred crop showing 1/[zoom] of the frame (1 → no crop). */
export function zoomCrop(zoom: number): CropRect | undefined {
  if (zoom <= 1.0001) return undefined;
  const side = Math.round((1 / zoom) * 1000) / 1000;
  const at = Math.round(((1 - side) / 2) * 1000) / 1000;
  return { x: at, y: at, w: side, h: side };
}

/** The zoom a clip's crop stands for (1 when it has none). */
export function zoomOf(clip: Pick<TimelineClip, 'crop'>): number {
  return clip.crop ? Math.round((1 / clip.crop.w) * 100) / 100 : 1;
}

/**
 * Fit & zoom's − / + (QA 2026-12-03: a 9:16 clip filled into another shape
 * cut people off). One zoom for the clip, relative to Fill (1): above 1 is
 * the centred crop above; below 1 shows more of the picture, an output-
 * shaped part of it around the focus with bars where the picture runs out,
 * down to the whole frame (Fit). Stored in the existing fields: Fill + crop,
 * or Fit + crop (native draws crop → fit already, both platforms).
 */
export const FRAME_ZOOMS = [
  0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2,
] as const;

/** Upright source size of the clip (its turn applied). */
type Size = { width: number; height: number };

/** The zoom that shows the whole frame (Fit); 1 when the source has the output's shape. */
export function fitZoom(src: Size, aspect: Aspect): number {
  const fill = fillWindow(src.width, src.height, aspect);
  return Math.min(fill.w, fill.h);
}

/** The clip's zoom on that scale. */
export function frameZoomOf(
  clip: Pick<TimelineClip, 'fit' | 'crop'>,
  src: Size,
  aspect: Aspect,
): number {
  if (clip.fit === 'fill') return zoomOf(clip);
  const fill = fillWindow(src.width, src.height, aspect);
  const z = Math.min(
    fill.w / (clip.crop?.w ?? 1),
    fill.h / (clip.crop?.h ?? 1),
  );
  return Math.round(Math.min(1, z) * 1000) / 1000;
}

/** The next zoom step from [zoom] towards [dir] (+1 in, −1 out), or null at the end. */
export function stepFrameZoom(
  zoom: number,
  dir: 1 | -1,
  src: Size,
  aspect: Aspect,
): number | null {
  const lowest = fitZoom(src, aspect);
  const steps = [lowest, ...FRAME_ZOOMS.filter(z => z > lowest + 0.02)];
  const next =
    dir > 0
      ? steps.find(z => z > zoom + 0.001)
      : [...steps].reverse().find(z => z < zoom - 0.001);
  return next ?? null;
}

/** Sets clip [index] to [zoom] on that scale, around [focus] (default: its own). */
export function setFrameZoom(
  clips: readonly TimelineClip[],
  index: number,
  zoom: number,
  src: Size,
  aspect: Aspect,
  focus?: Focus,
): TimelineClip[] {
  return clips.map((c, i) => {
    if (i !== index) return c;
    const f = focus ?? c.focus ?? CENTRE;
    if (zoom >= 1 - 1e-3) {
      const crop = zoomCrop(zoom);
      const filled: TimelineClip = { ...c, fit: 'fill', focus: f };
      return crop ? { ...filled, crop } : without(filled, 'crop');
    }
    const fill = fillWindow(src.width, src.height, aspect);
    const w = Math.min(1, fill.w / zoom);
    const h = Math.min(1, fill.h / zoom);
    // Keeps the focus for a later Fill; the whole frame needs no crop.
    if (w >= 0.999 && h >= 0.999)
      return without({ ...c, fit: 'fit', focus: f }, 'crop');
    const r3 = (x: number): number => Math.round(x * 1000) / 1000;
    const at = (p: number, size: number): number =>
      r3(Math.min(1 - size, Math.max(0, p - size / 2)));
    return {
      ...c,
      fit: 'fit',
      focus: f,
      crop: { x: at(f.x, w), y: at(f.y, h), w: r3(w), h: r3(h) },
    };
  });
}

/** Volume range of a clip's own sound (0 = muted, 1 = as recorded). */
export const MAX_CLIP_VOLUME = 2;

/**
 * Splits clip [index] at the beat nearest [atSec] (seconds into the clip),
 * so both halves stay on beats. The second half is new (the user's) and
 * keeps the clip's transition into the next one. Null if the clip is one
 * beat long or the split would land on its ends.
 */
export function splitClip(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  atSec: number,
  newId: string,
): TimelineClip[] | null {
  const clip = clips[index];
  if (!clip) return null;
  const beatSec = beatSecOf(grid);
  const beats = beatsOf(clip, beatSec);
  // [atSec] is edit time into the clip; the source moves [speed]× as fast.
  const length = clip.outSec - clip.inSec;
  const at = Math.round((atSec / editSecOf(clip)) * beats);
  if (beats < 2 || at < 1 || at > beats - 1) return null;
  const { transitionOut } = clip;
  // A ramped clip covers its footage unevenly: cut the curve where the
  // playhead is, not at the same share of footage.
  const ramp = clip.speedRamp;
  const u = ramp
    ? rampFractionAt(ramp, length, (at / beats) * editSecOf(clip))
    : at / beats;
  const [rampA, rampB] = ramp ? splitRamp(ramp, u) : [undefined, undefined];
  const first: TimelineClip = {
    ...without(clip, 'transitionOut'),
    beatCount: at,
    ...(rampA ? { speedRamp: rampA } : {}),
  };
  const second: TimelineClip = {
    ...clip,
    id: newId,
    origin: 'user',
    beatCount: beats - at,
    inSec: clip.inSec + length * u,
    ...(rampB ? { speedRamp: rampB } : {}),
    ...(transitionOut ? { transitionOut } : {}),
  };
  const next = [...clips];
  next.splice(index, 1, first, second);
  return relayout(next, grid);
}

/** A copy of clip [index] right after it (the user's). */
export function duplicateClip(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  newId: string,
): TimelineClip[] | null {
  const clip = clips[index];
  if (!clip) return null;
  const next = [...clips];
  next.splice(index + 1, 0, { ...clip, id: newId, origin: 'user' });
  return relayout(next, grid);
}

/** Turns clip [index] a quarter turn clockwise; Fill starts again from the centre. */
export function rotateClip(
  clips: readonly TimelineClip[],
  index: number,
): TimelineClip[] {
  return clips.map((c, i) => {
    if (i !== index) return c;
    const rotation = (((c.rotation ?? 0) + 90) % 360) as Rotation;
    const rest = without(c, 'focus', 'rotation');
    return rotation === 0 ? rest : { ...rest, rotation };
  });
}

/** Mirrors clip [index] left–right ('h') or top–bottom ('v'); twice = off. */
export function flipClip(
  clips: readonly TimelineClip[],
  index: number,
  axis: 'h' | 'v',
): TimelineClip[] {
  const key = axis === 'h' ? 'flipH' : 'flipV';
  return clips.map((c, i) => {
    if (i !== index) return c;
    if (c[key]) return without(c, key);
    return { ...c, [key]: true };
  });
}

/** Clip [index]'s own sound level, 0 (muted) – 2; 1 is left out. */
export function setClipVolume(
  clips: readonly TimelineClip[],
  index: number,
  volume: number,
): TimelineClip[] {
  const v =
    Math.round(Math.min(MAX_CLIP_VOLUME, Math.max(0, volume)) * 100) / 100;
  return clips.map((c, i) => {
    if (i !== index) return c;
    const rest = without(c, 'volume');
    return v === 1 ? rest : { ...rest, volume: v };
  });
}

/** What a clip plays at: one speed, or a ramp (two or more points). */
export type ClipSpeed = { speed: number } | { ramp: readonly RampPoint[] };

/**
 * Clip [index] at a new speed (Phase 14 Speed screen), the user's. The edit
 * is laid out again so every cut stays on a beat: the clip's source range
 * grows or shrinks to the nearest whole beats (trimmed, never stretched).
 * A flat ramp is saved as one speed; 1× leaves no speed field at all.
 */
export function setClipSpeed(
  clips: readonly TimelineClip[],
  grid: readonly number[],
  index: number,
  next: ClipSpeed,
): TimelineClip[] {
  const clip = clips[index];
  if (!clip) return [...clips];
  const base = without(clip, 'speed', 'speedRamp');
  let changed: TimelineClip;
  if ('ramp' in next && !isFlat(next.ramp)) {
    changed = { ...base, speedRamp: normalizeRamp(next.ramp) };
  } else {
    const s = clampSpeed(
      'ramp' in next ? next.ramp[0]?.speed ?? 1 : next.speed,
    );
    changed = Math.abs(s - 1) < 1e-6 ? base : { ...base, speed: s };
  }
  changed = { ...changed, origin: 'user' };
  // Beats are counted from the clip's new length on the edit.
  const beatSec = beatSecOf(grid);
  const k = Math.max(1, Math.round(editSecOf(changed) / beatSec));
  changed = { ...changed, beatCount: k };
  return relayout(
    clips.map((c, i) => (i === index ? changed : c)),
    grid,
  );
}

import { applyRecipe, filterById } from 'stellar-core/catalog/looks/filters';
import { lookOf } from 'stellar-core/engine/look';
import type { TimelineClip } from 'stellar-core/types/timeline';

/*
 * A clip's look baked into one 3D LUT, like the phone (Android Looks.kt +
 * LookMath, iOS LookMath.swift): the adjustments, then the filter blended
 * in at its strength. Vignette and grain are spatial, so the shader draws
 * them from `spatialOf`.
 */

/** Points per axis (the phone bakes 33). */
export const LUT_SIZE = 33;

/** Fade at 1 lifts black to this (LookMath.fadeLift). */
const FADE_LIFT = 0.25;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const luma = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

type Adjust = ReturnType<typeof lookOf>['adjust'];

/** LookMath.adjust: one display colour through the adjustments. */
export function adjustColor(
  rgb: readonly [number, number, number],
  a: Adjust,
): [number, number, number] {
  const gain = 2 ** a.exposure;
  let r = rgb[0] * gain;
  let g = rgb[1] * gain;
  let b = rgb[2] * gain;
  r *= 1 + 0.12 * a.warmth;
  b *= 1 - 0.12 * a.warmth;
  const k = 1 + 0.6 * a.contrast;
  r = clamp01((r - 0.5) * k + 0.5);
  g = clamp01((g - 0.5) * k + 0.5);
  b = clamp01((b - 0.5) * k + 0.5);
  const l = luma(r, g, b);
  const lift =
    0.25 * a.highlights * smoothstep(0.45, 1, l) +
    0.25 * a.shadows * (1 - smoothstep(0, 0.55, l));
  r += lift;
  g += lift;
  b += lift;
  const s = 1 + a.saturation;
  const l2 = luma(r, g, b);
  const f = FADE_LIFT * a.fade;
  const out = (x: number): number => f + clamp01(l2 + (x - l2) * s) * (1 - f);
  return [out(r), out(g), out(b)];
}

/** True when the clip's colours change (else the shader skips the LUT). */
export function changesColor(clip: TimelineClip): boolean {
  const l = lookOf(clip);
  const { vignette, sharpen, grain, ...colour } = l.adjust;
  void vignette;
  void sharpen;
  void grain;
  return (
    (l.filterId !== '' && l.filterIntensity > 0) ||
    Object.values(colour).some(v => v !== 0)
  );
}

/** A stable key for the clip's colour look (bake once per key). */
export function lookKey(clip: TimelineClip): string {
  const l = lookOf(clip);
  return JSON.stringify([l.filterId, l.filterIntensity, l.adjust]);
}

/**
 * The look as RGBA8 texels for a WebGL2 3D texture: red fastest, then
 * green, then blue.
 */
export function bakeLut(
  clip: TimelineClip,
  size: number = LUT_SIZE,
): Uint8Array {
  const l = lookOf(clip);
  const filter = filterById(l.filterId || undefined);
  const t = clamp01(l.filterIntensity);
  const out = new Uint8Array(size * size * size * 4);
  const n = size - 1;
  let i = 0;
  for (let bi = 0; bi < size; bi += 1) {
    for (let gi = 0; gi < size; gi += 1) {
      for (let ri = 0; ri < size; ri += 1) {
        const a = adjustColor([ri / n, gi / n, bi / n], l.adjust);
        const c = filter && t > 0 ? applyRecipe(a, filter.recipe) : a;
        out[i] = Math.round(255 * (a[0] + (c[0] - a[0]) * t));
        out[i + 1] = Math.round(255 * (a[1] + (c[1] - a[1]) * t));
        out[i + 2] = Math.round(255 * (a[2] + (c[2] - a[2]) * t));
        out[i + 3] = 255;
        i += 4;
      }
    }
  }
  return out;
}

/** Filters drawn by the shader instead of a colour LUT, in style order (1…). */
export const DRAWN_FILTERS = [
  'drawing',
  'cartoon',
  'smooth',
  'painting',
  'watercolour',
  'comic',
  'neon',
] as const;

/** Vignette, grain and the drawn filter (style 1…, 0 = none), drawn per pixel by the shader. */
export function spatialOf(clip: TimelineClip): {
  vignette: number;
  grain: number;
  style: number;
  amount: number;
} {
  const l = lookOf(clip);
  const { vignette, grain } = l.adjust;
  const style = (DRAWN_FILTERS as readonly string[]).indexOf(l.filterId) + 1;
  return { vignette, grain, style, amount: style > 0 ? l.filterIntensity : 0 };
}

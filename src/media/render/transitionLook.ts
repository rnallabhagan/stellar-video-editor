import type { TransitionType } from 'stellar-core/types/timeline';

/**
 * What a transition looks like at one moment, as numbers a shader can use
 * (the Transition inspector's previews now, the web player's compositor
 * later). The maths is the phone's, so the web draws what the phone draws:
 * iOS Core/TransitionPlan.swift and Android render/{Fades, ZoomTransitions,
 * LayeredTransitions, TransitionBlur, LumaWipe}.kt.
 */
export type TransitionLook = {
  /** How much clip B shows over clip A, 0 (only A) to 1 (only B). One-picture looks switch at the cut. */
  mix: number;
  /** Picture brightness: 1 as shot, 0 black (Fade's dip). */
  brightness: number;
  /** Zoom about the centre, 1 = none (Zoom). */
  scale: number;
  /** Where clip A's picture sits, in output widths (−1 = pushed fully off to the left). */
  aX: number;
  /** Where clip B's picture sits, in output widths (1 = just off to the right). */
  bX: number;
  /** Sideways motion blur, a fraction of the output width each side (Whip). */
  smear: number;
  /** Round blur radius, a fraction of the output height (Blur). */
  blur: number;
  /** Luma wipe: B's pixels darker than this show (alpha from [lumaAlpha]); null for no wipe. */
  lumaThreshold: number | null;
  /** Width of the luma wipe's soft edge, in brightness. */
  lumaSoft: number;
};

/** Zoom peak on the cut (iOS TransitionPlan.maxZoom, Android ZoomTransitions.MAX_ZOOM). */
export const ZOOM_MAX = 1.3;
/** Strongest Blur, of the frame height (TransitionPlan.blurMax, TransitionBlur.BLUR_MAX). */
export const BLUR_MAX = 0.06;
/** Strongest Whip smear, of the frame width (TransitionPlan.whipMax, TransitionBlur.WHIP_MAX). */
export const WHIP_MAX = 0.08;
/** Luma wipe's soft edge, in brightness (TransitionPlan.lumaSoft, LumaWipe.SOFT). */
export const LUMA_SOFT = 0.15;

/** The loop a preview plays: clip A's end, the cut at 1.5 s, clip B's start. */
export const PREVIEW_LOOP_SEC = 3;
/** What a still preview shows (prefers-reduced-motion): the cut, a half-blend. */
export const PREVIEW_STILL_SEC = 1.5;

const CUT_SEC = PREVIEW_LOOP_SEC / 2;

const PLAIN: TransitionLook = {
  mix: 0,
  brightness: 1,
  scale: 1,
  aX: 0,
  bX: 0,
  smear: 0,
  blur: 0,
  lumaThreshold: null,
  lumaSoft: LUMA_SOFT,
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Smooth ease in and out (the phone's `ease`, and the zoom / blur curve). */
export function smoothEase(p: number): number {
  return p * p * (3 - 2 * p);
}

/** Whip: cubic ease in and out, fastest in the middle (LayeredTransitions.whipEase). */
export function whipEase(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - (2 - 2 * p) ** 3 / 2;
}

/** Speed of the whip push, 0–1 of its fastest (LayeredTransitions.whipSpeed). */
export function whipSpeed(p: number): number {
  return (p < 0.5 ? 12 * p * p : 3 * (2 - 2 * p) * (2 - 2 * p)) / 3;
}

/** A pixel's alpha for [luma] under [threshold] (the luma wipe shader's maths, LumaWipe.alpha). */
export function lumaAlpha(luma: number, threshold: number): number {
  return clamp01((threshold - luma) / LUMA_SOFT);
}

/** One picture: A before the cut, B from it. */
const onePicture = (p: number): number => (p < 0.5 ? 0 : 1);

/** 0 at the window's edges, 1 on the cut (the zoom / blur / dip distance from the cut). */
const nearCut = (p: number): number => 1 - Math.abs(2 * p - 1);

/** A push: B pushes A off to the left, both moving by the eased progress. */
function push(eased: number): Pick<TransitionLook, 'aX' | 'bX' | 'mix'> {
  // Native shifts are in screen units (width = 2): −2·e and 2 − 2·e; halved here.
  return { aX: -eased, bX: 1 - eased, mix: 1 };
}

/**
 * The look of a [type] transition [progress] (0–1) through it; 0.5 is the
 * cut. Progress 0 is clip A as shot, 1 is clip B as shot.
 */
export function transitionLookAt(
  type: TransitionType,
  progress: number,
): TransitionLook {
  const p = clamp01(progress);
  switch (type) {
    case 'crossfade':
      // A linear mix, half and half on the cut (LayeredTransitions.topAt).
      return { ...PLAIN, mix: p };
    case 'dip':
      // Linear down to black on the cut and back up (Fades.dipFactor).
      return { ...PLAIN, mix: onePicture(p), brightness: Math.abs(2 * p - 1) };
    case 'zoom': {
      // In towards the cut, out after it (ZoomTransitions.scaleAt).
      const q = nearCut(p);
      return {
        ...PLAIN,
        mix: onePicture(p),
        scale: 1 + (ZOOM_MAX - 1) * smoothEase(q),
      };
    }
    case 'blur':
      // Blurs out to the switch and back in (TransitionBlur.amountAt).
      return {
        ...PLAIN,
        mix: onePicture(p),
        blur: BLUR_MAX * smoothEase(nearCut(p)),
      };
    case 'slide':
      // At the ends just one clip, as shot (B parked off-screen = A alone).
      return p <= 0
        ? PLAIN
        : p >= 1
        ? { ...PLAIN, mix: 1 }
        : { ...PLAIN, ...push(smoothEase(p)) };
    case 'whip':
      // A Slide with a sharper ease, smeared as hard as it moves.
      return p <= 0
        ? PLAIN
        : p >= 1
        ? { ...PLAIN, mix: 1 }
        : { ...PLAIN, ...push(whipEase(p)), smear: WHIP_MAX * whipSpeed(p) };
    case 'luma':
      // B over A keyed by B's own brightness, darkest first (LumaWipe.threshold).
      if (p <= 0) return PLAIN;
      if (p >= 1) return { ...PLAIN, mix: 1 };
      return {
        ...PLAIN,
        mix: 1,
        lumaThreshold: smoothEase(p) * (1 + 2 * LUMA_SOFT),
      };
    case 'cut':
    case 'match':
      return { ...PLAIN, mix: onePicture(p) };
  }
}

/**
 * The loop time a still preview shows (a tile not playing, reduced
 * motion): 35 % of the way into the transition, where each one shows its
 * character (on the cut itself a Fade is plain black); an instant cut
 * shows clip A's last frame.
 */
export function previewStillSec(durationSec: number): number {
  const d = Math.min(Math.max(0, durationSec), PREVIEW_LOOP_SEC);
  return d > 0 ? CUT_SEC - 0.15 * d : CUT_SEC - 0.001;
}

/**
 * Where preview loop time [loopSec] falls for a transition [durationSec]
 * long, centred on the loop's cut (capped to the loop): [progress] through
 * the transition, null outside it (and always for an instant cut: A shows
 * before PREVIEW_STILL_SEC, B from it); [aFrame] / [bFrame] blend each
 * clip's two stills — A from its earlier frame at the loop's start to its
 * last frame at the cut, B from its first frame at the cut to its later one
 * at the loop's end.
 */
export function previewMoment(
  loopSec: number,
  durationSec: number,
): { progress: number | null; aFrame: number; bFrame: number } {
  const t =
    ((loopSec % PREVIEW_LOOP_SEC) + PREVIEW_LOOP_SEC) % PREVIEW_LOOP_SEC;
  const d = Math.min(Math.max(0, durationSec), PREVIEW_LOOP_SEC);
  const start = CUT_SEC - d / 2;
  const progress =
    d > 0 && t >= start && t < start + d ? (t - start) / d : null;
  return {
    progress,
    aFrame: clamp01(t / CUT_SEC),
    bFrame: clamp01((t - CUT_SEC) / CUT_SEC),
  };
}

/**
 * The look at loop time [loopSec]: inside the transition its look, outside
 * it clip A as shot before the cut and clip B from it.
 */
export function previewLookAt(
  type: TransitionType,
  loopSec: number,
  durationSec: number,
): TransitionLook {
  const { progress } = previewMoment(loopSec, durationSec);
  if (progress !== null) return transitionLookAt(type, progress);
  const t =
    ((loopSec % PREVIEW_LOOP_SEC) + PREVIEW_LOOP_SEC) % PREVIEW_LOOP_SEC;
  return transitionLookAt(type, t < CUT_SEC ? 0 : 1);
}

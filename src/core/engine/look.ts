import type {
  AdjustmentKey,
  Adjustments,
  TimelineClip,
} from '../types/timeline';

/**
 * Looks (§14b Phase 11): a clip's filter, its strength and colour
 * adjustments. Pure helpers; native renders them (TimelineParser `Look`).
 * Defaults are left out of the clip, so an untouched clip stays exactly as
 * it was saved before Phase 11.
 */

export type Look = Pick<
  TimelineClip,
  'filterId' | 'filterIntensity' | 'adjust'
>;

/** Adjustment sliders in display order; bipolar = −1…1 from the middle. */
export const ADJUSTMENTS: readonly { key: AdjustmentKey; bipolar: boolean }[] =
  [
    // Owner's Look design (2026-11-24): these six first...
    { key: 'exposure', bipolar: true },
    { key: 'contrast', bipolar: true },
    { key: 'warmth', bipolar: true },
    { key: 'saturation', bipolar: true },
    { key: 'fade', bipolar: false },
    { key: 'grain', bipolar: false },
    // ...then highlights, shadows, vignette and sharpen join the same list.
    { key: 'highlights', bipolar: true },
    { key: 'shadows', bipolar: true },
    { key: 'vignette', bipolar: false },
    { key: 'sharpen', bipolar: false },
  ];

const round2 = (x: number): number => Math.round(x * 100) / 100;
const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, x));

/** The clip's look with defaults filled in. */
export function lookOf(clip: TimelineClip): Required<Look> & {
  adjust: Required<Adjustments>;
} {
  const a = clip.adjust ?? {};
  return {
    filterId: clip.filterId ?? '',
    filterIntensity: clip.filterIntensity ?? 1,
    adjust: Object.fromEntries(
      ADJUSTMENTS.map(({ key }) => [key, a[key] ?? 0]),
    ) as Required<Adjustments>,
  };
}

/** True when the clip has no filter and no adjustment. */
export function hasLook(clip: TimelineClip): boolean {
  const l = lookOf(clip);
  return (
    l.filterId !== '' || Object.values(l.adjust).some(v => Math.abs(v) > 0)
  );
}

/** A clip with [look] merged in; zero / default values are removed. */
export function withLook(clip: TimelineClip, look: Look): TimelineClip {
  const next: TimelineClip = { ...clip };
  delete next.filterId;
  delete next.filterIntensity;
  delete next.adjust;

  const filterId = 'filterId' in look ? look.filterId : clip.filterId;
  if (filterId) {
    next.filterId = filterId;
    const intensity = round2(
      clamp(
        'filterIntensity' in look
          ? look.filterIntensity ?? 1
          : clip.filterIntensity ?? 1,
        0,
        1,
      ),
    );
    if (intensity !== 1) next.filterIntensity = intensity;
  }

  const merged: Adjustments = { ...clip.adjust, ...look.adjust };
  const adjust: Adjustments = {};
  for (const { key, bipolar } of ADJUSTMENTS) {
    const v = round2(clamp(merged[key] ?? 0, bipolar ? -1 : 0, 1));
    if (v !== 0) adjust[key] = v;
  }
  if (Object.keys(adjust).length > 0) next.adjust = adjust;
  return next;
}

/**
 * Applies [look] to clip [index], or to every clip when [index] is 'all'.
 * Returns a new array; clips keep their ids, times and transitions.
 */
export function setLook(
  clips: readonly TimelineClip[],
  index: number | 'all',
  look: Look,
): TimelineClip[] {
  return clips.map((c, i) =>
    index === 'all' || i === index ? withLook(c, look) : c,
  );
}

/** Removes the filter and every adjustment (Reset). */
export function resetLook(
  clips: readonly TimelineClip[],
  index: number | 'all',
): TimelineClip[] {
  return clips.map((c, i) => {
    if (index !== 'all' && i !== index) return c;
    const next = { ...c };
    delete next.filterId;
    delete next.filterIntensity;
    delete next.adjust;
    return next;
  });
}

/** The timeline's clips without any look ("Before" while comparing). */
export function withoutLooks(clips: readonly TimelineClip[]): TimelineClip[] {
  return resetLook(clips, 'all');
}

/** Filters (§14b Phase 11): our own LUT looks, see src/looks/filters.ts. */

/** Owner's Look design (2026-11-24): All · Essentials · Warm · Cool · Night · B&W, plus Outdoors. */
export type FilterCategory =
  | 'essentials'
  | 'warm'
  | 'cool'
  | 'night'
  | 'bw'
  | 'outdoors';

/** An RGB nudge, each channel −0.1…0.1, added in shadows or highlights. */
export type Tint = readonly [number, number, number];

/** Colour recipe; every field is optional and 0 = unchanged. */
export type Recipe = {
  /** Stops, −1…1. */
  exposure?: number;
  /** −1…1. */
  contrast?: number;
  /** −1…1 (−1 = grey). */
  saturation?: number;
  /** Cool −1…1 warm. */
  warmth?: number;
  /** Magenta −1…1 green. */
  tint?: number;
  /** Lifted blacks, 0…0.3. */
  fade?: number;
  shadowTint?: Tint;
  highlightTint?: Tint;
  /** Black and white. */
  mono?: boolean;
};

export type Filter = {
  id: string;
  name: string;
  categories: readonly FilterCategory[];
  recipe: Recipe;
};

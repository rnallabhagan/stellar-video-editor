/**
 * Our own filters. Each is a recipe, the same one for live preview, export
 * and the swatch thumbnails. Names and recipes are ours.
 */
import type { Filter, FilterCategory, Recipe } from '../../types/look';

export const FILTER_CATEGORIES: readonly FilterCategory[] = [
  'essentials',
  'warm',
  'cool',
  'night',
  'bw',
  'outdoors',
];

export const FILTERS: readonly Filter[] = [
  // Drawn looks (2026-12-03, Drawing … Neon): no colour recipe; the renderers' picture pass
  // draws them at the filter's strength (Android VignetteSharpen, iOS frame
  // kernel, web compositor), so they also play live and export the same.
  {
    id: 'drawing',
    name: 'Drawing',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'cartoon',
    name: 'Cartoon',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'smooth',
    name: 'Smooth',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'painting',
    name: 'Painting',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'watercolour',
    name: 'Watercolour',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'comic',
    name: 'Comic',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'neon',
    name: 'Neon',
    categories: ['essentials'],
    recipe: {},
  },
  {
    id: 'clean',
    name: 'Clean',
    categories: ['essentials'],
    recipe: { contrast: 0.12, saturation: 0.1 },
  },
  {
    id: 'paper',
    name: 'Paper',
    categories: ['essentials'],
    recipe: { fade: 0.1, saturation: -0.25, warmth: 0.05, contrast: -0.05 },
  },
  {
    id: 'low-sun',
    name: 'Low Sun',
    categories: ['warm'],
    recipe: {
      warmth: 0.3,
      exposure: 0.05,
      saturation: 0.08,
      highlightTint: [0.05, 0.03, 0],
    },
  },
  {
    id: 'ember',
    name: 'Ember',
    categories: ['warm'],
    recipe: {
      warmth: 0.35,
      contrast: 0.25,
      saturation: 0.12,
      shadowTint: [0.04, 0, 0],
    },
  },
  {
    id: 'harbour',
    name: 'Harbour',
    categories: ['cool', 'outdoors'],
    recipe: { warmth: -0.35, contrast: 0.08, shadowTint: [0, 0.02, 0.05] },
  },
  {
    id: 'salt-air',
    name: 'Salt Air',
    categories: ['cool', 'outdoors'],
    recipe: {
      exposure: 0.1,
      fade: 0.08,
      warmth: -0.15,
      saturation: -0.05,
      highlightTint: [0, 0.02, 0.03],
    },
  },
  {
    id: 'moss',
    name: 'Moss',
    categories: ['outdoors'],
    recipe: {
      saturation: -0.2,
      tint: 0.3,
      contrast: 0.1,
      shadowTint: [0, 0.04, 0.02],
    },
  },
  {
    id: 'trailhead',
    name: 'Trailhead',
    categories: ['outdoors', 'warm'],
    recipe: {
      contrast: 0.22,
      saturation: -0.05,
      warmth: 0.12,
      shadowTint: [0.02, 0.01, 0],
    },
  },
  {
    id: 'powder',
    name: 'Powder',
    categories: ['outdoors', 'cool'],
    recipe: {
      exposure: 0.15,
      warmth: -0.25,
      saturation: -0.1,
      fade: 0.05,
      highlightTint: [0, 0.01, 0.03],
    },
  },
  {
    id: 'dune',
    name: 'Dune',
    categories: ['outdoors', 'warm'],
    recipe: {
      warmth: 0.4,
      saturation: -0.05,
      contrast: 0.1,
      highlightTint: [0.04, 0.02, 0],
    },
  },
  {
    id: 'sodium',
    name: 'Sodium',
    categories: ['night', 'warm'],
    recipe: {
      warmth: 0.5,
      tint: -0.1,
      contrast: 0.18,
      shadowTint: [0.03, 0.01, 0],
    },
  },
  {
    id: 'night-bus',
    name: 'Night Bus',
    categories: ['night', 'cool'],
    recipe: {
      warmth: -0.2,
      contrast: 0.2,
      shadowTint: [0, 0.03, 0.06],
      highlightTint: [0.05, 0, 0.03],
    },
  },
  {
    id: 'mono',
    name: 'Mono',
    categories: ['bw'],
    recipe: { mono: true, contrast: 0.1 },
  },
  {
    id: 'silver',
    name: 'Silver',
    categories: ['bw'],
    recipe: { mono: true, contrast: 0.35, fade: 0.04 },
  },
];

export const filterById = (id: string | undefined): Filter | undefined =>
  id ? FILTERS.find(f => f.id === id) : undefined;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const luma = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * One colour (0–1 RGB, display-referred) through a recipe. Pure; used to
 * bake the `.cube` files and in tests.
 */
export function applyRecipe(
  rgb: readonly [number, number, number],
  recipe: Recipe,
): [number, number, number] {
  let [r, g, b] = rgb;
  const gain = 2 ** (recipe.exposure ?? 0);
  r *= gain;
  g *= gain;
  b *= gain;

  const w = recipe.warmth ?? 0;
  r *= 1 + 0.1 * w;
  b *= 1 - 0.1 * w;
  g *= 1 + 0.06 * (recipe.tint ?? 0);

  const c = 1 + (recipe.contrast ?? 0);
  [r, g, b] = [r, g, b].map(x => clamp01((x - 0.5) * c + 0.5));

  const l = luma(r, g, b);
  const s = recipe.mono ? 0 : 1 + (recipe.saturation ?? 0);
  [r, g, b] = [r, g, b].map(x => clamp01(l + (x - l) * s));

  const sh = recipe.shadowTint ?? [0, 0, 0];
  const hi = recipe.highlightTint ?? [0, 0, 0];
  const l2 = luma(r, g, b);
  const shW = (1 - l2) ** 2;
  const hiW = l2 ** 2;
  r = clamp01(r + sh[0] * shW + hi[0] * hiW);
  g = clamp01(g + sh[1] * shW + hi[1] * hiW);
  b = clamp01(b + sh[2] * shW + hi[2] * hiW);

  const fade = recipe.fade ?? 0;
  return [r, g, b].map(x => clamp01(fade + x * (1 - fade))) as [
    number,
    number,
    number,
  ];
}

/**
 * [applyRecipe] on every pixel of RGBA bytes, in place: the same sums,
 * without a throwaway array per pixel (filter swatches on a phone).
 * Alpha is left alone.
 */
export function applyRecipeToPixels(
  px: Uint8ClampedArray,
  recipe: Recipe,
): void {
  const gain = 2 ** (recipe.exposure ?? 0);
  const w = recipe.warmth ?? 0;
  const rGain = gain * (1 + 0.1 * w);
  const gGain = gain * (1 + 0.06 * (recipe.tint ?? 0));
  const bGain = gain * (1 - 0.1 * w);
  const c = 1 + (recipe.contrast ?? 0);
  const s = recipe.mono ? 0 : 1 + (recipe.saturation ?? 0);
  const sh = recipe.shadowTint ?? [0, 0, 0];
  const hi = recipe.highlightTint ?? [0, 0, 0];
  const fade = recipe.fade ?? 0;
  for (let i = 0; i < px.length; i += 4) {
    let r = clamp01(((px[i] / 255) * rGain - 0.5) * c + 0.5);
    let g = clamp01(((px[i + 1] / 255) * gGain - 0.5) * c + 0.5);
    let b = clamp01(((px[i + 2] / 255) * bGain - 0.5) * c + 0.5);
    const l = luma(r, g, b);
    r = clamp01(l + (r - l) * s);
    g = clamp01(l + (g - l) * s);
    b = clamp01(l + (b - l) * s);
    const l2 = luma(r, g, b);
    const shW = (1 - l2) ** 2;
    const hiW = l2 ** 2;
    r = clamp01(r + sh[0] * shW + hi[0] * hiW);
    g = clamp01(g + sh[1] * shW + hi[1] * hiW);
    b = clamp01(b + sh[2] * shW + hi[2] * hiW);
    px[i] = clamp01(fade + r * (1 - fade)) * 255;
    px[i + 1] = clamp01(fade + g * (1 - fade)) * 255;
    px[i + 2] = clamp01(fade + b * (1 - fade)) * 255;
  }
}

/**
 * A 3D LUT in `.cube` text: red changes fastest, then green, then blue
 * (the .cube convention). [size] points per axis.
 */
export function cubeText(filter: Filter, size = 17): string {
  const lines = [`TITLE "${filter.name}"`, `LUT_3D_SIZE ${size}`];
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const out = applyRecipe(
          [ri / (size - 1), gi / (size - 1), bi / (size - 1)],
          filter.recipe,
        );
        lines.push(out.map(v => v.toFixed(4)).join(' '));
      }
    }
  }
  return lines.join('\n') + '\n';
}

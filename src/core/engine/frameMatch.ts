/**
 * Match cut scoring (Android `FrameMatch.Score`, iOS `Core/FrameMatch`):
 * frames as a W × H grid of r, g, b (0–1, row by row), compared by colour
 * plus half their brightness edges. Pure; each platform turns frames into
 * grids. The same numbers on every platform.
 */

export const MATCH_GRID_W = 16;
export const MATCH_GRID_H = 9;
/** Search step in clip B, seconds (the default). */
export const MATCH_STEP_SEC = 0.1;

/** Brightness steps to the right and down, per cell. */
export function matchEdges(grid: ArrayLike<number>): number[] {
  const w = MATCH_GRID_W;
  const h = MATCH_GRID_H;
  const luma = (x: number, y: number): number => {
    const i = (y * w + x) * 3;
    return 0.2126 * grid[i] + 0.7152 * grid[i + 1] + 0.0722 * grid[i + 2];
  };
  const out = new Array<number>(w * h * 2).fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = luma(x, y);
      out[(y * w + x) * 2] = x + 1 < w ? luma(x + 1, y) - l : 0;
      out[(y * w + x) * 2 + 1] = y + 1 < h ? luma(x, y + 1) - l : 0;
    }
  }
  return out;
}

/** How unlike two grids are: lower = more alike. */
export function matchScore(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let colour = 0;
  for (let i = 0; i < a.length; i++) colour += Math.abs(a[i] - b[i]);
  colour /= a.length;
  const ea = matchEdges(a);
  const eb = matchEdges(b);
  let edge = 0;
  for (let i = 0; i < ea.length; i++) edge += Math.abs(ea[i] - eb[i]);
  edge /= ea.length;
  return colour + 0.5 * edge;
}

/**
 * The lowest score, nudged towards [preferSec] so near-equal frames keep
 * the in-point. Null when there are no candidates.
 */
export function bestMatch(
  candidates: readonly { sec: number; score: number }[],
  preferSec: number,
  spanSec: number,
): { sec: number; score: number } | null {
  let best: { sec: number; score: number } | null = null;
  let bestCost = Infinity;
  for (const c of candidates) {
    const cost =
      c.score + 0.02 * (Math.abs(c.sec - preferSec) / Math.max(spanSec, 1e-6));
    if (cost < bestCost) {
      bestCost = cost;
      best = c;
    }
  }
  return best;
}

/** The times searched in clip B: [from, to] every [step] seconds. */
export function matchTimes(
  fromSec: number,
  toSec: number,
  stepSec = MATCH_STEP_SEC,
): number[] {
  const step = stepSec > 0.01 ? stepSec : MATCH_STEP_SEC;
  const out: number[] = [];
  for (let k = 0; fromSec + k * step <= toSec + 1e-9; k++) {
    out.push(Math.round((fromSec + k * step) * 1000) / 1000);
  }
  return out;
}

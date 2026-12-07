import { uprightSize } from 'stellar-core/engine/frame';
import type { CropRect, Focus } from 'stellar-core/types/timeline';

/**
 * How one clip's frame sits in the output (the phone's compositor, Swift
 * `StellarCompositor.picture` / Android CompositionBuilder): turned upright
 * (the file's rotation plus the clip's turn), mirrored, cropped, then fitted
 * (letterboxed) or filled around its focus, over black.
 */
export type PictureParams = {
  /** The decoded frame as stored. */
  frameWidth: number;
  frameHeight: number;
  /** The file's own clockwise rotation (its metadata). */
  fileRotation: number;
  /** The clip's extra clockwise turn (Phase 14). */
  turn?: number;
  flipH?: boolean;
  flipV?: boolean;
  /** 0–1 of the upright (mirrored) frame, top-left. */
  crop?: CropRect;
  /** Fill the output (else fit inside it). */
  fill: boolean;
  /** With fill: the point to keep in the middle, 0–1 (Swift `focusX/Y`). */
  focus?: Focus;
};

/**
 * 2D affine map: x' = a·x + c·y + e, y' = b·x + d·y + f (the DOMMatrix
 * order). Column-major for a GLSL mat3: (a, b, 0, c, d, 0, e, f, 1).
 */
export type Affine = readonly [number, number, number, number, number, number];

/** The visible part of a filled source (Swift `ClipFrame.window`): centre and size, 0–1. */
export function fillWindowForRatio(
  sourceWidth: number,
  sourceHeight: number,
  ratio: number,
  focusX: number,
  focusY: number,
): { cx: number; cy: number; w: number; h: number } {
  const source = sourceWidth / sourceHeight;
  const w = source > ratio ? ratio / source : 1;
  const h = source > ratio ? 1 : source / ratio;
  const clamp = (c: number, size: number): number =>
    Math.min(1 - size / 2, Math.max(size / 2, c));
  return { cx: clamp(focusX, w), cy: clamp(focusY, h), w, h };
}

/** A 0–1 point of the upright frame, back in the stored frame (inverse of core `uprightPoint`). */
function storedPoint(x: number, y: number, rotation: number): [number, number] {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return [y, 1 - x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [1 - y, x];
    default:
      return [x, y];
  }
}

/**
 * Where an output point (0–1, top-left) samples the stored frame (0–1,
 * top-left); outside 0–1 is the black around a fitted picture.
 */
export function sourcePoint(
  p: PictureParams,
  outWidth: number,
  outHeight: number,
  ox: number,
  oy: number,
): [number, number] {
  const rotation = p.fileRotation + (p.turn ?? 0);
  const upright = uprightSize(p.frameWidth, p.frameHeight, rotation);
  const crop = p.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const cw = crop.w * upright.width;
  const ch = crop.h * upright.height;

  // Output pixels → cropped pixels: undo the fit / fill.
  let s: number;
  let tx: number;
  let ty: number;
  if (p.fill) {
    const win = fillWindowForRatio(
      cw,
      ch,
      outWidth / outHeight,
      p.focus?.x ?? 0.5,
      p.focus?.y ?? 0.5,
    );
    s = Math.max(outWidth / cw, outHeight / ch);
    tx = outWidth / 2 - win.cx * cw * s;
    ty = outHeight / 2 - win.cy * ch * s;
  } else {
    s = Math.min(outWidth / cw, outHeight / ch);
    tx = (outWidth - cw * s) / 2;
    ty = (outHeight - ch * s) / 2;
  }
  const cx = (ox * outWidth - tx) / s;
  const cy = (oy * outHeight - ty) / s;

  // Cropped pixels → the mirrored upright frame, 0–1 → before the mirror.
  const fx = (cx + crop.x * upright.width) / upright.width;
  const fy = (cy + crop.y * upright.height) / upright.height;
  const ux = p.flipH ? 1 - fx : fx;
  const uy = p.flipV ? 1 - fy : fy;
  return storedPoint(ux, uy, rotation);
}

/** The same map as one affine matrix, for the shader (every step is affine). */
export function outputToSource(
  p: PictureParams,
  outWidth: number,
  outHeight: number,
): Affine {
  const [e, f] = sourcePoint(p, outWidth, outHeight, 0, 0);
  const [x1, y1] = sourcePoint(p, outWidth, outHeight, 1, 0);
  const [x2, y2] = sourcePoint(p, outWidth, outHeight, 0, 1);
  return [x1 - e, y1 - f, x2 - e, y2 - f, e, f];
}

export function applyAffine(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

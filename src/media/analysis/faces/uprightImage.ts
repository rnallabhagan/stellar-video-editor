import type { LumaFrame } from '../luma';

/** A grey picture as RGBA bytes (what ImageData holds). */
export type GreyImage = {
  readonly width: number;
  readonly height: number;
  /** width × height × 4 bytes: R = G = B = luma, A = 255. */
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
};

/**
 * The frame turned upright (by its clockwise `rotation`) as a grey RGBA
 * picture, for the face detector. Faces are found from brightness alone,
 * like the phone (Android hands ML Kit the luma with neutral colour); the
 * detector gets the picture upright, as ML Kit and Vision do after applying
 * the rotation, so its boxes are already in upright coordinates.
 *
 * Pixel mapping matches `uprightPoint` in stellar-core (engine/frame.ts):
 * stored (x, y) lands at upright (h−1−y, x) for 90°, (w−1−x, h−1−y) for
 * 180° and (y, w−1−x) for 270°.
 */
export function uprightGreyImage(
  frame: LumaFrame,
  rotation: number,
): GreyImage {
  const { width: w, height: h, pixels } = frame;
  const turn = (((Math.round(rotation / 90) % 4) + 4) % 4) * 90;
  const sideways = turn === 90 || turn === 270;
  const outW = sideways ? h : w;
  const outH = sideways ? w : h;
  const rgba = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let u: number;
      let v: number;
      if (turn === 90) {
        u = h - 1 - y;
        v = x;
      } else if (turn === 180) {
        u = w - 1 - x;
        v = h - 1 - y;
      } else if (turn === 270) {
        u = y;
        v = w - 1 - x;
      } else {
        u = x;
        v = y;
      }
      const luma = pixels[y * w + x];
      const at = (v * outW + u) * 4;
      rgba[at] = luma;
      rgba[at + 1] = luma;
      rgba[at + 2] = luma;
      rgba[at + 3] = 255;
    }
  }
  return { width: outW, height: outH, rgba };
}

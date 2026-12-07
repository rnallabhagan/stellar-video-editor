/**
 * One sampled frame as brightness (luma, 0–255) only, row by row
 * (↔ LumaFrame.kt / Core/VisualSignals.swift).
 */
export type LumaFrame = {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
};

export function lumaFrame(
  width: number,
  height: number,
  pixels: Uint8Array,
): LumaFrame {
  if (pixels.length !== width * height) {
    throw new Error(`Expected ${width * height} pixels, got ${pixels.length}`);
  }
  return { width, height, pixels };
}

/** Fit inside maxSide × maxSide, keeping the aspect ratio (integer maths). */
export function targetSize(
  width: number,
  height: number,
  maxSide: number,
): [number, number] {
  if (width <= maxSide && height <= maxSide) return [width, height];
  return width >= height
    ? [maxSide, Math.max(1, Math.trunc((height * maxSide) / width))]
    : [Math.max(1, Math.trunc((width * maxSide) / height)), maxSide];
}

/** Where a decoder's luma (Y) plane sits in its buffer. */
export type LumaPlane = {
  data: Uint8Array;
  /** Bytes per row (can be wider than the picture). */
  rowStride: number;
  /** Bytes per sample: 1 for 8-bit video, 2 for 10/12-bit. */
  pixelStride: 1 | 2;
  /**
   * 16-bit samples only: right shift that leaves the top 8 bits. Android's
   * P010 keeps the value in the high bits (8); WebCodecs' I420P10 in the
   * low 10 (2), I420P12 in the low 12 (4).
   */
  shift?: number;
  /** The visible area. */
  cropLeft: number;
  cropTop: number;
  cropWidth: number;
  cropHeight: number;
};

/**
 * Shrinks a luma plane by averaging blocks of pixels (box filter), the same
 * maths as LumaScaler.kt / .swift, so blur values are comparable between
 * clips and platforms.
 */
export function scalePlane(plane: LumaPlane, maxSide: number): LumaFrame {
  const { data, rowStride, pixelStride, cropLeft, cropTop } = plane;
  const { cropWidth, cropHeight } = plane;
  const shift = plane.shift ?? 8;
  const [outW, outH] = targetSize(cropWidth, cropHeight, maxSide);
  const blockW = Math.max(1, Math.trunc(cropWidth / outW));
  const blockH = Math.max(1, Math.trunc(cropHeight / outH));
  const count = blockW * blockH;
  const out = new Uint8Array(outW * outH);
  const sums = new Int32Array(outW);

  for (let oy = 0; oy < outH; oy += 1) {
    sums.fill(0);
    const srcY0 = cropTop + Math.trunc((oy * cropHeight) / outH);
    for (let dy = 0; dy < blockH; dy += 1) {
      const row = (srcY0 + dy) * rowStride;
      for (let ox = 0; ox < outW; ox += 1) {
        const srcX0 = cropLeft + Math.trunc((ox * cropWidth) / outW);
        let s = 0;
        for (let dx = 0; dx < blockW; dx += 1) {
          const at = row + (srcX0 + dx) * pixelStride;
          s +=
            pixelStride === 1
              ? data[at]
              : Math.min(
                  255,
                  ((data[at] | (data[at + 1] << 8)) >> shift) & 0xff,
                );
        }
        sums[ox] += s;
      }
    }
    for (let ox = 0; ox < outW; ox += 1) {
      out[oy * outW + ox] = Math.trunc(sums[ox] / count);
    }
  }
  return lumaFrame(outW, outH, out);
}

/** Shrinks an existing frame (returned unchanged if already small). */
export function scaleFrame(frame: LumaFrame, maxSide: number): LumaFrame {
  if (frame.width <= maxSide && frame.height <= maxSide) return frame;
  return scalePlane(
    {
      data: frame.pixels,
      rowStride: frame.width,
      pixelStride: 1,
      cropLeft: 0,
      cropTop: 0,
      cropWidth: frame.width,
      cropHeight: frame.height,
    },
    maxSide,
  );
}

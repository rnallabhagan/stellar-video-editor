import type { VideoSample } from 'mediabunny';
import { lumaFrame, scalePlane, type LumaFrame } from './luma';

/**
 * The luma (Y) of a decoded frame, box-scaled to fit [maxSide], in the
 * stored (not rotated) orientation, like the phone reads its decoder's Y
 * plane. YUV formats: plane 0 as is (8-bit) or its top 8 bits (10/12-bit).
 * RGB formats (rare: some browsers hand those out) are turned back into
 * video-range luma with the frame's matrix.
 */
export async function lumaOfSample(
  sample: VideoSample,
  maxSide: number,
): Promise<LumaFrame> {
  const format = sample.format;
  if (!format) throw new Error('Decoded frame has no readable pixel format.');
  const data = new Uint8Array(sample.allocationSize());
  const [y] = await sample.copyTo(data);
  const width = sample.visibleRect.width;
  const height = sample.visibleRect.height;

  if (format.startsWith('I4') || format === 'NV12') {
    const deep = format.endsWith('P10') ? 2 : format.endsWith('P12') ? 4 : 0;
    return scalePlane(
      {
        data: data.subarray(y.offset),
        rowStride: y.stride,
        pixelStride: deep ? 2 : 1,
        shift: deep,
        cropLeft: 0,
        cropTop: 0,
        cropWidth: width,
        cropHeight: height,
      },
      maxSide,
    );
  }

  const bgr = format.startsWith('BGR');
  const bt709 = sample.colorSpace.matrix === 'bt709';
  const pixels = rgbToLuma(
    data.subarray(y.offset),
    y.stride,
    width,
    height,
    bgr,
    bt709,
  );
  return scalePlane(
    {
      data: pixels.pixels,
      rowStride: width,
      pixelStride: 1,
      cropLeft: 0,
      cropTop: 0,
      cropWidth: width,
      cropHeight: height,
    },
    maxSide,
  );
}

/** Video-range luma (16–235) from 8-bit RGB, BT.601 or BT.709 weights. */
export function rgbToLuma(
  data: Uint8Array,
  stride: number,
  width: number,
  height: number,
  bgr: boolean,
  bt709: boolean,
): LumaFrame {
  const [kr, kg, kb] = bt709 ? [0.2126, 0.7152, 0.0722] : [0.299, 0.587, 0.114];
  const out = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = row * stride + x * 4;
      const r = data[bgr ? at + 2 : at];
      const g = data[at + 1];
      const b = data[bgr ? at : at + 2];
      out[row * width + x] = Math.round(
        16 + ((kr * r + kg * g + kb * b) * 219) / 255,
      );
    }
  }
  return lumaFrame(width, height, out);
}

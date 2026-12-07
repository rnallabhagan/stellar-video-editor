import { scaleFrame, scalePlane, targetSize, lumaFrame } from '../luma';

// Ported from Android LumaScalerTest.kt, plus the WebCodecs 10/12-bit layout.

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

describe('luma scaling (Android LumaScalerTest)', () => {
  it('averages 2×2 blocks and ignores row padding', () => {
    // 4×4 image, rows padded to 6 bytes (padding = 99, must be ignored).
    const data = bytes(
      ...[10, 20, 200, 200, 99, 99],
      ...[30, 40, 200, 200, 99, 99],
      ...[0, 0, 100, 100, 99, 99],
      ...[0, 0, 100, 100, 99, 99],
    );
    const frame = scalePlane(
      {
        data,
        rowStride: 6,
        pixelStride: 1,
        cropLeft: 0,
        cropTop: 0,
        cropWidth: 4,
        cropHeight: 4,
      },
      2,
    );
    expect([frame.width, frame.height]).toEqual([2, 2]);
    expect([...frame.pixels]).toEqual([25, 200, 0, 100]); // (10+20+30+40)/4 = 25
  });

  it('reads the high byte of Android 10-bit samples (value in the top bits)', () => {
    // 2×1 image, little-endian 16-bit: 0xC800 → 200, 0x3200 → 50.
    const frame = scalePlane(
      {
        data: bytes(0x00, 0xc8, 0x00, 0x32),
        rowStride: 4,
        pixelStride: 2,
        shift: 8,
        cropLeft: 0,
        cropTop: 0,
        cropWidth: 2,
        cropHeight: 1,
      },
      256,
    );
    expect([...frame.pixels]).toEqual([200, 50]);
  });

  it('reads WebCodecs 10-bit samples (value in the low 10 bits)', () => {
    // 800 → 200 and 200 → 50 after dropping the 2 lowest bits.
    const frame = scalePlane(
      {
        data: bytes(800 & 0xff, 800 >> 8, 200 & 0xff, 200 >> 8),
        rowStride: 4,
        pixelStride: 2,
        shift: 2,
        cropLeft: 0,
        cropTop: 0,
        cropWidth: 2,
        cropHeight: 1,
      },
      256,
    );
    expect([...frame.pixels]).toEqual([200, 50]);
  });

  it('respects the crop rectangle', () => {
    const frame = scalePlane(
      {
        data: bytes(1, 2, 3, 4, 5, 6),
        rowStride: 3,
        pixelStride: 1,
        cropLeft: 1,
        cropTop: 1,
        cropWidth: 2,
        cropHeight: 1,
      },
      256,
    );
    expect([...frame.pixels]).toEqual([5, 6]);
  });

  it('target size keeps the aspect ratio', () => {
    expect(targetSize(1920, 1080, 256)).toEqual([256, 144]);
    expect(targetSize(1080, 1920, 256)).toEqual([144, 256]);
    expect(targetSize(200, 100, 256)).toEqual([200, 100]);
  });

  it('leaves small frames alone', () => {
    const small = lumaFrame(2, 1, bytes(7, 9));
    expect(scaleFrame(small, 256)).toBe(small);
  });
});

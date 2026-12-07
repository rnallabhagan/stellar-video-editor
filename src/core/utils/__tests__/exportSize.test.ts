import {
  clipsFrameRate,
  exportSpaceNeeded,
  hasRoomFor,
  estimateExportBytes,
  videoBitrate,
  formatMegabytes,
} from '../exportSize';

describe('estimateExportBytes', () => {
  it('uses the encoder bitrates', () => {
    // (12 Mbps + 128 kbps) × 30 s / 8
    expect(estimateExportBytes(30, 1080)).toBe(45_480_000);
    expect(estimateExportBytes(30, 720)).toBe(22_980_000);
    // 4K 60 fps high: 90 Mbps video.
    expect(
      estimateExportBytes(10, { height: 2160, fps: 60, quality: 'high' }),
    ).toBe(((90_000_000 + 128_000) * 10) / 8);
    expect(videoBitrate({ height: 1080, quality: 'high' })).toBe(20_000_000);
    expect(videoBitrate({ height: 720, fps: 60 })).toBe(9_000_000);
  });

  it('is 0 for an empty edit', () => {
    expect(estimateExportBytes(0, 1080)).toBe(0);
    expect(estimateExportBytes(-3, 720)).toBe(0);
  });
});

describe('formatMegabytes', () => {
  it('rounds to whole MB from 10 MB, one decimal below', () => {
    expect(formatMegabytes(45_480_000)).toBe('45 MB');
    expect(formatMegabytes(7_660_000)).toBe('7.7 MB');
    expect(formatMegabytes(0)).toBe('0.1 MB');
  });
});

describe('export space', () => {
  it('needs two copies of the file plus a margin', () => {
    // 30 s at 1080p ≈ 45.5 MB; ×2 + 150 MB
    expect(exportSpaceNeeded(30, 1080)).toBeCloseTo(
      2 * 45_480_000 + 150_000_000,
      -4,
    );
    expect(exportSpaceNeeded(30, 720)).toBeLessThan(
      exportSpaceNeeded(30, 1080),
    );
  });

  it('only blocks when free space is known and too small', () => {
    expect(hasRoomFor(500, 400)).toBe(false);
    expect(hasRoomFor(500, 500)).toBe(true);
    expect(hasRoomFor(500, -1)).toBe(true);
  });
});

describe('clipsFrameRate', () => {
  const clip = (uri: string, sec: number) => ({ uri, inSec: 0, outSec: sec });
  it('60 when most of the edit was filmed at 50/60 fps and the phone can save it', () => {
    const clips = [clip('a', 6), clip('b', 4)];
    expect(clipsFrameRate(clips, { a: 59.94, b: 30 }, true)).toBe(60);
    expect(clipsFrameRate(clips, { a: 50, b: 30 }, true)).toBe(60);
    expect(clipsFrameRate(clips, { a: 30, b: 60 }, true)).toBe(30);
    expect(clipsFrameRate(clips, { a: 60, b: 60 }, false)).toBe(30);
  });
  it('unknown rates count as 30', () => {
    expect(clipsFrameRate([clip('a', 3)], {}, true)).toBe(30);
    expect(clipsFrameRate([], {}, true)).toBe(30);
  });
});

/**
 * Rough size of an exported MP4, for the Export quality cards.
 *
 * Must match the encoder settings natively (`ExportOptions.bitrate` in
 * TimelineParser.kt and Core/Timeline.swift): video 6 / 12 / 40 Mbps at
 * 720p / 1080p / 4K (high quality 10 / 20 / 60), × 1.5 at 60 fps; AAC
 * audio ~128 kbps. The encoder may undershoot on calm footage, so this is
 * an upper estimate.
 */
export type ExportHeight = 720 | 1080 | 2160;
export type ExportFps = 30 | 60;
export type ExportQuality = 'standard' | 'high';
export type ExportSettings = {
  height: ExportHeight;
  fps?: ExportFps;
  quality?: ExportQuality;
};

const VIDEO_BPS: Record<ExportHeight, Record<ExportQuality, number>> = {
  720: { standard: 6_000_000, high: 10_000_000 },
  1080: { standard: 12_000_000, high: 20_000_000 },
  2160: { standard: 40_000_000, high: 60_000_000 },
};
const AUDIO_BPS = 128_000;

const settingsOf = (s: ExportHeight | ExportSettings): ExportSettings =>
  typeof s === 'number' ? { height: s } : s;

/** Video bitrate the encoder is asked for, bits/s. */
export function videoBitrate(settings: ExportHeight | ExportSettings): number {
  const { height, fps = 30, quality = 'standard' } = settingsOf(settings);
  const base = VIDEO_BPS[height][quality];
  return fps >= 60 ? (base / 2) * 3 : base;
}

/** Estimated bytes for [durationSec] with these settings (or just a height). */
export function estimateExportBytes(
  durationSec: number,
  settings: ExportHeight | ExportSettings,
): number {
  const sec = Math.max(0, durationSec);
  return ((videoBitrate(settings) + AUDIO_BPS) * sec) / 8;
}

/** Headroom on top of the files themselves (the system needs some too). */
const SPACE_MARGIN_BYTES = 150_000_000;

/**
 * Free space an export needs: the rendered file, the copy in the gallery
 * (Movies/Stellar or Photos), and a margin.
 */
export function exportSpaceNeeded(
  durationSec: number,
  settings: ExportHeight | ExportSettings,
): number {
  return 2 * estimateExportBytes(durationSec, settings) + SPACE_MARGIN_BYTES;
}

/** False only when the free space is known (≥ 0) and too small. */
export function hasRoomFor(neededBytes: number, freeBytes: number): boolean {
  return freeBytes < 0 || freeBytes >= neededBytes;
}

/** "≈ 45 MB" style label (1 MB = 10^6 bytes, like Android's file sizes). */
export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb < 10
    ? `${Math.max(0.1, Math.round(mb * 10) / 10)} MB`
    : `${Math.round(mb)} MB`;
}

/** The clips' own rate counts as 60 fps from here up (50 fps PAL included). */
const HIGH_RATE_MIN = 49;

/**
 * "Same as clips" (Export, owner's design 2026-11-24): 60 fps when at least
 * half of the edit's time comes from clips filmed at 50/60 fps and the
 * encoder can save 60 fps ([can60]); otherwise 30. Clips with no known
 * rate (photos, older files) count as 30.
 */
export function clipsFrameRate(
  clips: readonly { uri: string; inSec: number; outSec: number }[],
  rates: Readonly<Record<string, number | null | undefined>>,
  can60: boolean,
): ExportFps {
  if (!can60) return 30;
  let high = 0;
  let total = 0;
  for (const c of clips) {
    const sec = Math.max(0, c.outSec - c.inSec);
    total += sec;
    if ((rates[c.uri] ?? 0) >= HIGH_RATE_MIN) high += sec;
  }
  return total > 0 && high / total >= 0.5 ? 60 : 30;
}

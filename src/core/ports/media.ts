import type {
  AnalyzeOptions,
  AnalyzeProgress,
  ClipSignals,
  EncoderLimits,
  ExportOptions,
  MatchFrameOptions,
  PreviewResult,
  ProbeResult,
  RenderProgress,
  StellarMediaErrorCode,
} from '../types/media';
import type { Timeline } from '../types/timeline';

/**
 * The media port (docs/ARCHITECTURE.md §2): everything the editor needs
 * from a platform's media stack. Adapters: `stellar-media` on the phone
 * (Kotlin + Swift), `stellar-media-web` in the browser.
 *
 * Media is addressed by `uri`: a content:// or file:// URI on the phone, an
 * adapter-defined id on the web. The core never opens it itself.
 * Calls reject with an error whose code `errorCodeOf` reads (CLAUDE.md §6.1).
 */
export interface MediaEngine {
  /** Duration, size, rotation and dates of a video. */
  probe(uri: string): Promise<ProbeResult>;

  /** A photo as a still video, so it's analysed, played and exported like a clip. */
  photoToVideo(uri: string): Promise<{ uri: string; durationSec: number }>;

  /** Raw signals for one clip; rejects with E_CANCELLED after cancelAnalysis(). */
  analyzeClip(
    uri: string,
    options?: Partial<AnalyzeOptions>,
  ): Promise<ClipSignals>;
  cancelAnalysis(): void;
  /** Changes whenever signal extraction changes; it's part of the cache key. */
  getAnalyzerVersion(): number;
  /** Subscribes to analysis progress; returns an unsubscribe function. */
  onAnalyzeProgress(handler: (event: AnalyzeProgress) => void): () => void;

  /** A frame of a clip as an image the platform can show (URI or URL). */
  getThumbnail(
    uri: string,
    timeSec: number,
    maxWidth?: number,
  ): Promise<string>;
  /** The same with a look applied (filter swatches). */
  getFilterThumbnail(
    uri: string,
    timeSec: number,
    filterId: string,
    maxWidth?: number,
  ): Promise<string>;
  /** Match cut: the time in clip B whose frame looks most like clip A's. */
  matchFrame(
    options: MatchFrameOptions,
  ): Promise<{ sec: number; score: number }>;

  /** A low-resolution render of the timeline for playback. */
  renderPreview(timeline: Timeline): Promise<PreviewResult>;
  /** The finished video, saved where the platform keeps videos. */
  exportVideo(
    timeline: Timeline,
    options?: ExportOptions,
  ): Promise<{ uri: string }>;
  /** One still of the timeline (e.g. a video thumbnail), drawn by the exporter. */
  grabFrame(
    timeline: Timeline,
    atSec: number,
    width: number,
    height: number,
  ): Promise<{ uri: string }>;
  /** Stops the running preview and/or export. */
  cancelRender(): void;
  onRenderProgress(handler: (event: RenderProgress) => void): () => void;

  /** What this device's encoder can export (4K, 60 fps). */
  getEncoderLimits(): EncoderLimits;
  /** Free space where renders are written, in bytes; -1 if unknown. */
  getFreeSpaceBytes(): number;

  /** The contract error code a rejected call carries, if any. */
  errorCodeOf(error: unknown): StellarMediaErrorCode | null;
}

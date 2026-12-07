/**
 * The media contract's data types (docs/ARCHITECTURE.md §2): what every
 * MediaEngine adapter (phone: stellar-media in Kotlin/Swift; web:
 * stellar-media-web) takes and returns. Shapes are shared by all
 * platforms; changing one is a contract change for every adapter.
 */

/** Basic metadata for one video, read by `probe()`. */
export type ProbeResult = {
  durationSec: number;
  width: number;
  height: number;
  /** Clockwise rotation in degrees from the file metadata: 0, 90, 180 or 270. */
  rotation: number;
  /** When the video was filmed, if the file says so. */
  createdAtMs: number | null;
  sizeBytes: number | null;
  lastModifiedMs: number | null;
  /** File name as shown to the user, e.g. "VID_20251102_101500.mp4". */
  displayName: string | null;
  /** Frames per second of the video track, if the file says (older natives: absent). */
  frameRate?: number | null;
};

/** Error codes native code rejects with (CLAUDE.md §6.1). */
export type StellarMediaErrorCode =
  | 'E_URI_ACCESS'
  | 'E_DECODE'
  | 'E_UNSUPPORTED_CODEC'
  | 'E_CANCELLED'
  | 'E_RENDER'
  | 'E_STORAGE'
  | 'E_OOM'
  /** Android: the media provider was too slow; the source may be fine. */
  | 'E_TIMEOUT';

export type MediaKind = 'video' | 'photo';

/** Sampling settings for analysis (CLAUDE.md §6.2). */
export type AnalyzeOptions = {
  sampleFps: number;
  frameWidth: number;
  faceFps: number;
  faceFrameWidth: number;
  audioWindowSec: number;
  /** False skips face detection entirely (Standard editing mode). */
  faces: boolean;
};

/** Raw per-clip measurements produced by analysis (CLAUDE.md §7). */
export type ClipSignals = {
  analyzerVersion: number;
  uri: string;
  durationSec: number;
  width: number;
  height: number;
  rotation: number;
  createdAtMs: number | null;

  frameTimes: number[];
  motion: number[];
  /**
   * Where the picture changed most per frame: centroid of the luma
   * difference, 0–1 of the upright frame (−1 = still). ANALYZER_VERSION 5;
   * absent in older analyses.
   */
  motionX?: number[];
  motionY?: number[];
  blur: number[];
  brightness: number[];
  clipped: number[];
  sceneCuts: number[];

  faceTimes: number[];
  faceCount: number[];
  faceArea: number[];
  smile: number[];
  /**
   * Centre of the largest face per face check, 0–1 of the upright frame
   * (−1 = no face). ANALYZER_VERSION 5; absent in older analyses.
   */
  faceX?: number[];
  faceY?: number[];

  audioTimes: number[];
  rms: number[];
  peak: number[];
  hasAudio: boolean;
};

export type AnalyzeStage = 'frames' | 'audio' | 'done';

export type AnalyzeProgress = {
  uri: string;
  /** 0–1 for this clip. */
  progress: number;
  stage: AnalyzeStage;
};

export type ExportOptions = {
  /** Short side: 720, 1080 or 2160 (4K, see getEncoderLimits). */
  height: 720 | 1080 | 2160;
  /** Frames per second (default 30). */
  fps?: 30 | 60;
  /** 'high' asks the encoder for a higher bitrate (default 'standard'). */
  quality?: 'standard' | 'high';
};

export type PreviewResult = {
  /** file:// path in the app cache, for the video player. */
  uri: string;
  /** True if this exact timeline was rendered before (no render ran). */
  cached: boolean;
};

export type MatchFrameOptions = {
  /** Clip A and the time of its frame to match (its last frame). */
  uriA: string;
  atSecA: number;
  /** Clip B and the part of it to search. */
  uriB: string;
  fromSec: number;
  toSec: number;
  /** Search step, seconds (default 0.1). */
  stepSec?: number;
  /** Near-equal frames keep this time (the current in-point). */
  preferSec?: number;
};

export type EncoderLimits = { uhd: boolean; uhd60: boolean; fhd60: boolean };

export type RenderProgress = { kind: 'preview' | 'export'; progress: number };

export const DEFAULT_ANALYZE_OPTIONS: AnalyzeOptions = {
  sampleFps: 2,
  frameWidth: 256,
  faceFps: 1,
  faceFrameWidth: 480,
  audioWindowSec: 0.1,
  faces: true,
};

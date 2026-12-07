import type { ClipSignals } from './signals';
import type { Reason } from './timeline';

/**
 * Types used inside the scoring engine (CLAUDE.md §9). The engine turns
 * ClipSignals (raw, per sample) into windows, scores them and picks moments.
 */

/** Weights of the four score components; they sum to 1 (§9.4). */
export type Weights = {
  audio: number;
  motion: number;
  faces: number;
  quality: number;
};

export type Preset = {
  weights: Weights;
  /** Target length of each picked clip, seconds. */
  avgClipSec: number;
};

/** The four score components of a window, each 0–1 (§9.3). */
export type Components = {
  /** null when the clip has no audio. */
  audio: number | null;
  motion: number;
  /** null when faces were not looked for (Standard editing mode). */
  faces: number | null;
  quality: number;
};

/** A window with its final score and the reasons it may be picked. */
export type ScoredWindow = NormalizedWindow & {
  components: Components;
  score: number;
  reasons: Reason[];
};

/** One clip's analysis plus its scored windows, input to selection. */
export type ScoredClip = {
  signals: ClipSignals;
  windows: ScoredWindow[];
};

/** A chosen moment (§9.5). Times are in the source video, seconds. */
export type Pick = {
  uri: string;
  /** Index of the source in the input clip list. */
  clipIndex: number;
  startSec: number;
  endSec: number;
  /** The key instant (loudest / most motion); beat snapping centres on it. */
  peakSec: number;
  score: number;
  reasons: Reason[];
  /** Most faces seen in the moment, for the "N faces" chip. */
  faceCount: number;
  createdAtMs: number | null;
  /** Length of the source video, so beat snapping stays inside it. */
  sourceDurationSec: number;
  /** True if moved to start/end at a scene cut. */
  shiftedToCut: boolean;
};

export type SkipReason = 'too_short';

export type Selection = {
  /** In final edit order: by filming time, then by position in the clip. */
  picks: Pick[];
  /** Edit length to aim for: the request, or less if footage ran out. */
  targetSec: number;
  /** Clip length to aim for: the style's, or shorter when many clips share the length. */
  clipSec: number;
  skipped: { uri: string; reason: SkipReason }[];
};

/**
 * One 3 s window of a clip with its signals aggregated (§9.1).
 * `null` = no samples of that signal fell inside the window.
 */
export type WindowFeatures = {
  uri: string;
  startSec: number;
  endSec: number;
  /** Mean of the top half of motion samples. */
  motion: number | null;
  /** Max audio RMS. */
  rms: number | null;
  /** Max audio peak. */
  peak: number | null;
  /** Max face count. */
  faceCount: number | null;
  /** Max largest-face area ratio. */
  faceArea: number | null;
  /** Max smile probability (−1 = no face seen). */
  smile: number | null;
  /** Median blur (Laplacian variance) — higher = sharper. */
  blur: number | null;
  /** Mean brightness 0–255. */
  brightness: number | null;
  /** Mean fraction of crushed/blown pixels. */
  clipped: number | null;
  /** Scene cuts strictly inside the window (seconds). */
  sceneCuts: number[];
};

/** A window with its signals normalized to 0–1 within its clip (§9.2). */
export type NormalizedWindow = WindowFeatures & {
  motionN: number;
  rmsN: number;
  peakN: number;
  faceAreaN: number;
  blurN: number;
};

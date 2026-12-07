import type {
  AnalyzeOptions,
  AnalyzeProgress,
  ClipSignals,
  StellarMediaErrorCode,
} from 'stellar-core/types/media';
import type { FaceAssets } from '../analysis/faces/mediapipeFaces';
import type { WorkerMedia } from '../remote/remoteMedia';
import type { SongAnalysis } from '../beats/analyzeSong';
import type { BeatHints } from '../beats/hints';

/** Messages to the analysis worker. */
export type AnalyzeRequest =
  | {
      type: 'analyze';
      id: number;
      uri: string;
      /** Files are cloned to the worker cheaply (no copy of the bytes). */
      file: WorkerMedia;
      options: AnalyzeOptions;
      /** Where the face model is, for analyses that look for faces. */
      faceAssets?: FaceAssets;
    }
  | {
      type: 'song';
      id: number;
      file: WorkerMedia;
      hints?: BeatHints;
      maxSec?: number;
    }
  | { type: 'cancel'; id: number };

/** Messages from the analysis worker. */
export type AnalyzeResponse =
  | { type: 'progress'; id: number; event: AnalyzeProgress }
  | { type: 'result'; id: number; signals: ClipSignals }
  | { type: 'song-progress'; id: number; fraction: number }
  | { type: 'song'; id: number; analysis: SongAnalysis }
  | {
      type: 'error';
      id: number;
      code: StellarMediaErrorCode;
      message: string;
    };

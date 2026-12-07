import type {
  AnalyzeOptions,
  AnalyzeProgress,
  ClipSignals,
  StellarMediaErrorCode,
} from 'stellar-core/types/media';

/** Messages to the analysis worker. */
export type AnalyzeRequest =
  | {
      type: 'analyze';
      id: number;
      uri: string;
      /** Files are cloned to the worker cheaply (no copy of the bytes). */
      file: Blob;
      options: AnalyzeOptions;
    }
  | { type: 'cancel'; id: number };

/** Messages from the analysis worker. */
export type AnalyzeResponse =
  | { type: 'progress'; id: number; event: AnalyzeProgress }
  | { type: 'result'; id: number; signals: ClipSignals }
  | {
      type: 'error';
      id: number;
      code: StellarMediaErrorCode;
      message: string;
    };

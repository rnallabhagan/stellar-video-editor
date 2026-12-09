import type { MediaEngine } from 'stellar-core/ports/media';
import {
  DEFAULT_ANALYZE_OPTIONS,
  type AnalyzeProgress,
} from 'stellar-core/types/media';
import {
  createInlineAnalyzer,
  createWorkerAnalyzer,
  type ClipAnalyzer,
  type SongOptions,
} from './analysis/analyzer';
import type { SongAnalysis } from './beats/analyzeSong';
import { WEB_ANALYZER_VERSION } from './analysis/analyzerVersion';
import { errorCodeOf, notYet } from './errors';
import { probeBlob, type MediaBlob } from './probe/probe';
import { startModuleWorker } from './workers/workerUrls';
import { matchFrameIn } from './match/matchFrame';
import { filterStillOf, thumbnailOf } from './thumbnails/thumbnails';
import type { FaceAssets } from './analysis/faces/mediapipeFaces';

export { analyzeBlob } from './analysis/analyzeBlob';
export {
  createInlineAnalyzer,
  createWorkerAnalyzer,
  type ClipAnalyzer,
} from './analysis/analyzer';
export { WEB_ANALYZER_VERSION } from './analysis/analyzerVersion';
export {
  PREVIEW_SHORT_SIDE,
  createWebPlayer,
  type WebPlayer,
  type WebPlayerOptions,
} from './player/webPlayer';
export { WAVEFORM_PER_SEC, waveformOf } from './audio/waveform';
export { MediaError, errorCodeOf } from './errors';
export { faceAssetsAt, type FaceAssets } from './analysis/faces/mediapipeFaces';
export { probeBlob, type MediaBlob } from './probe/probe';
export {
  RemoteMedia,
  isRemote,
  withBlockCache,
  type RangeReader,
} from './remote/remoteMedia';
export { GrowingFile } from './remote/growingFile';
export { filterStillOf, thumbnailOf } from './thumbnails/thumbnails';
export {
  drawTexts,
  editorFontFamilyOf,
  textBoxOf,
  textFontFamilies,
} from './render/textDraw';
export {
  exportEdit,
  type ExportFile,
  type ExportProgress,
  type WebExportOptions,
} from './render/exportEdit';
export { gridOf, matchFrameIn } from './match/matchFrame';
export * from './render/transitionLook';
export {
  startModuleWorker,
  workerUrlsAt,
  type WorkerUrls,
} from './workers/workerUrls';
export {
  stillToSource,
  createTransitionPreview,
  type PreviewFrames,
  type StillFraming,
  type TransitionPreview,
} from './render/transitionPreview';

export {
  analyzeSong,
  songFacts,
  SONG_ANALYZER_VERSION,
  type SongFacts,
  type SongAnalysis,
  type SongHooks,
} from './beats/analyzeSong';
export { gridFromHints, type BeatHints } from './beats/hints';
export type { SongOptions } from './analysis/analyzer';
export { MIN_BEAT_CONFIDENCE, type BeatGridResult } from './beats/beatTrack';

export type WebMediaOptions = {
  /**
   * Turns a media uri (the app's media library id) into the file to read.
   * Rejects with E_URI_ACCESS when the file is gone or permission was
   * withdrawn (the editor then offers Relink).
   */
  resolveFile: (uri: string) => Promise<MediaBlob>;
  /** Where analysis runs; default: a Web Worker (or this thread without one). */
  analyzer?: ClipAnalyzer;
  /** Where the face model is (Advanced mode); without it no faces are looked for. */
  faceAssets?: FaceAssets;
  /** The analysis worker's script (`workerUrlsAt`); without it analysis runs on this thread. */
  analyzeWorkerUrl?: string;
};

/** Default thumbnail width, as on the phone. */
const THUMB_WIDTH = 320;

/** Analysis in a Web Worker where the browser has them. */
function defaultAnalyzer(
  workerUrl: string | undefined,
  faceAssets?: FaceAssets,
): ClipAnalyzer {
  if (typeof Worker === 'undefined' || !workerUrl) {
    return createInlineAnalyzer();
  }
  return createWorkerAnalyzer(() => startModuleWorker(workerUrl), faceAssets);
}

/**
 * The browser's MediaEngine: probe, thumbnails, clip analysis (in a
 * worker) and match cut frame matching. Preview and export have their own
 * modules (player, exportEdit); the engine's other methods reject with a
 * clear message. `dispose` ends its worker when the editor closes.
 */
export type WebMediaEngine = MediaEngine & {
  dispose(): void;
  /**
   * A song's beats, downbeats and loudness, found in the analysis worker
   * (decoded a block at a time). With usable [SongOptions.hints] the beats
   * are the host's and only the loudness is measured.
   */
  analyzeSong(
    uri: string,
    options?: SongOptions,
    onProgress?: (fraction: number) => void,
  ): Promise<SongAnalysis>;
};

export function createWebMediaEngine({
  resolveFile,
  faceAssets,
  analyzeWorkerUrl,
  analyzer = defaultAnalyzer(analyzeWorkerUrl, faceAssets),
}: WebMediaOptions): WebMediaEngine {
  const listeners = new Set<(event: AnalyzeProgress) => void>();
  // Filter swatches of one frame share one decode.
  const stills = new Map<string, Promise<string>>();
  const stillOf = (
    uri: string,
    timeSec: number,
    width: number,
  ): Promise<string> => {
    const key = `${uri}|${timeSec}|${width}`;
    let still = stills.get(key);
    if (!still) {
      if (stills.size > 8) stills.clear();
      still = resolveFile(uri).then(f => thumbnailOf(f, timeSec, width));
      still.catch(() => stills.delete(key));
      stills.set(key, still);
    }
    return still;
  };
  const emit = (event: AnalyzeProgress): void => {
    for (const listener of listeners) listener(event);
  };

  return {
    probe: async uri => probeBlob(await resolveFile(uri)),
    // Through the swatches' cache: Filters' plain swatch and its filtered
    // ones share one decode.
    getThumbnail: (uri, timeSec, maxWidth = THUMB_WIDTH) =>
      stillOf(uri, timeSec, maxWidth),
    errorCodeOf,

    analyzeClip: async (uri, options = {}) =>
      analyzer.analyze(
        uri,
        await resolveFile(uri),
        { ...DEFAULT_ANALYZE_OPTIONS, ...options },
        emit,
      ),
    analyzeSong: async (uri, options = {}, onProgress) =>
      analyzer.analyzeSong(await resolveFile(uri), options, onProgress),
    cancelAnalysis: () => analyzer.cancel(),
    dispose: () => {
      listeners.clear();
      stills.clear();
      analyzer.dispose?.();
    },
    getAnalyzerVersion: () => WEB_ANALYZER_VERSION,
    onAnalyzeProgress: handler => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },

    photoToVideo: () => Promise.reject(notYet('photoToVideo')),
    getFilterThumbnail: async (
      uri,
      timeSec,
      filterId,
      maxWidth = THUMB_WIDTH,
    ) => filterStillOf(await stillOf(uri, timeSec, maxWidth), filterId),
    matchFrame: async options =>
      matchFrameIn(
        await resolveFile(options.uriA),
        await resolveFile(options.uriB),
        options,
      ),
    renderPreview: () => Promise.reject(notYet('renderPreview')),
    exportVideo: () => Promise.reject(notYet('exportVideo')),
    grabFrame: () => Promise.reject(notYet('grabFrame')),
    cancelRender: () => undefined,
    onRenderProgress: () => () => undefined,
    getEncoderLimits: () => ({ uhd: false, uhd60: false, fhd60: false }),
    getFreeSpaceBytes: () => -1,
  };
}

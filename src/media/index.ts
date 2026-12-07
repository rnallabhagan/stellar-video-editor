import type { MediaEngine } from 'stellar-core/ports/media';
import {
  DEFAULT_ANALYZE_OPTIONS,
  type AnalyzeProgress,
} from 'stellar-core/types/media';
import {
  createInlineAnalyzer,
  createWorkerAnalyzer,
  type ClipAnalyzer,
} from './analysis/analyzer';
import { WEB_ANALYZER_VERSION } from './analysis/analyzerVersion';
import { errorCodeOf, notYet } from './errors';
import { probeBlob, type MediaBlob } from './probe/probe';
import { matchFrameIn } from './match/matchFrame';
import { filterStillOf, thumbnailOf } from './thumbnails/thumbnails';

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
export { probeBlob, type MediaBlob } from './probe/probe';
export { filterStillOf, thumbnailOf } from './thumbnails/thumbnails';
export { drawTexts, textBoxOf, textFontFamilies } from './render/textDraw';
export {
  exportEdit,
  type ExportFile,
  type ExportProgress,
  type WebExportOptions,
} from './render/exportEdit';
export { gridOf, matchFrameIn } from './match/matchFrame';
export * from './render/transitionLook';
export {
  stillToSource,
  createTransitionPreview,
  type PreviewFrames,
  type StillFraming,
  type TransitionPreview,
} from './render/transitionPreview';

export type WebMediaOptions = {
  /**
   * Turns a media uri (the app's media library id) into the file to read.
   * Rejects with E_URI_ACCESS when the file is gone or permission was
   * withdrawn (the editor then offers Relink).
   */
  resolveFile: (uri: string) => Promise<MediaBlob>;
  /** Where analysis runs; default: a Web Worker (or this thread without one). */
  analyzer?: ClipAnalyzer;
};

/** Default thumbnail width, as on the phone. */
const THUMB_WIDTH = 320;

/** Analysis in a Web Worker where the browser has them. */
function defaultAnalyzer(): ClipAnalyzer {
  if (typeof Worker === 'undefined') return createInlineAnalyzer();
  return createWorkerAnalyzer(
    () =>
      new Worker(new URL('./workers/analyze.worker.ts', import.meta.url), {
        type: 'module',
      }),
  );
}

/**
 * The browser's MediaEngine (docs/ARCHITECTURE.md §2). Built so far: probe
 * and thumbnails (Phase B), clip analysis without faces (Phase C), match
 * cut frame matching (Transitions). Preview,
 * render and export come in their phases and reject with a clear message
 * until then.
 */
export function createWebMediaEngine({
  resolveFile,
  analyzer = defaultAnalyzer(),
}: WebMediaOptions): MediaEngine {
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
    getThumbnail: async (uri, timeSec, maxWidth = THUMB_WIDTH) =>
      thumbnailOf(await resolveFile(uri), timeSec, maxWidth),
    errorCodeOf,

    analyzeClip: async (uri, options = {}) =>
      analyzer.analyze(
        uri,
        await resolveFile(uri),
        { ...DEFAULT_ANALYZE_OPTIONS, ...options },
        emit,
      ),
    cancelAnalysis: () => analyzer.cancel(),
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

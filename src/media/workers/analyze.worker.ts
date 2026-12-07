import { analyzeBlob } from '../analysis/analyzeBlob';
import { analyzeSong } from '../beats/analyzeSong';
import { fromWorker, isRemote } from '../remote/remoteMedia';
import { sharedFaceFinder } from '../analysis/faces/faceFinder';
import {
  createMediaPipeFaceFinder,
  type FaceAssets,
} from '../analysis/faces/mediapipeFaces';
import { errorCodeOf } from '../errors';
import type { AnalyzeRequest, AnalyzeResponse } from './protocol';

/**
 * Runs clip and song analysis off the main thread, so the page stays
 * smooth while videos and songs are decoded. One file per message; cancel
 * by id. Faces
 * are found with MediaPipe, loaded from the host's assets on the first clip
 * that looks for faces and kept for the worker's life (only the worker
 * loads it: the page never downloads it).
 */
let faceAssets: FaceAssets | null = null;
const faceFinder = sharedFaceFinder(() =>
  faceAssets
    ? createMediaPipeFaceFinder(faceAssets)
    : Promise.reject(new Error('No face model was given.')),
);
const scope = self as unknown as {
  postMessage(message: AnalyzeResponse): void;
  onmessage: ((event: MessageEvent<AnalyzeRequest>) => void) | null;
};
const cancelled = new Set<number>();

scope.onmessage = event => {
  const request = event.data;
  if (request.type === 'cancel') {
    cancelled.add(request.id);
    return;
  }
  const { id } = request;
  if (request.type === 'analyze' && request.faceAssets) {
    faceAssets = request.faceAssets;
  }
  const file = fromWorker(request.file);
  const isCancelled = (): boolean => cancelled.has(id);
  const work: Promise<AnalyzeResponse> =
    request.type === 'song'
      ? analyzeSong(file, {
          hints: request.hints,
          maxSec: request.maxSec,
          isCancelled,
          onProgress: fraction =>
            scope.postMessage({ type: 'song-progress', id, fraction }),
        }).then(analysis => ({ type: 'song', id, analysis }))
      : analyzeBlob(request.uri, file, request.options, {
          onProgress: progress =>
            scope.postMessage({ type: 'progress', id, event: progress }),
          isCancelled,
          faceFinder,
        }).then(signals => ({ type: 'result', id, signals }));
  work
    .then(
      response => scope.postMessage(response),
      (error: unknown) =>
        scope.postMessage({
          type: 'error',
          id,
          code: errorCodeOf(error) ?? 'E_DECODE',
          message: error instanceof Error ? error.message : String(error),
        }),
    )
    .finally(() => {
      cancelled.delete(id);
      if (isRemote(file)) file.reader.close?.();
    });
};

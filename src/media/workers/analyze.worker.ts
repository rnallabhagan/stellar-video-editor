import { analyzeBlob } from '../analysis/analyzeBlob';
import { sharedFaceFinder } from '../analysis/faces/faceFinder';
import { createMediaPipeFaceFinder } from '../analysis/faces/mediapipeFaces';
import { errorCodeOf } from '../errors';
import type { AnalyzeRequest, AnalyzeResponse } from './protocol';

/**
 * Runs clip analysis off the main thread, so the page stays smooth while
 * videos are decoded. One clip at a time per message; cancel by id. Faces
 * are found with MediaPipe, loaded on the first clip and kept for the
 * worker's life (only the worker loads it: the page never downloads it).
 */
const faceFinder = sharedFaceFinder(createMediaPipeFaceFinder);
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
  analyzeBlob(request.uri, request.file, request.options, {
    onProgress: progress =>
      scope.postMessage({ type: 'progress', id, event: progress }),
    isCancelled: () => cancelled.has(id),
    faceFinder,
  })
    .then(
      signals => scope.postMessage({ type: 'result', id, signals }),
      (error: unknown) =>
        scope.postMessage({
          type: 'error',
          id,
          code: errorCodeOf(error) ?? 'E_DECODE',
          message: error instanceof Error ? error.message : String(error),
        }),
    )
    .finally(() => cancelled.delete(id));
};

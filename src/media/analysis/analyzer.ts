import type {
  AnalyzeOptions,
  AnalyzeProgress,
  ClipSignals,
} from 'stellar-core/types/media';
import { MediaError } from '../errors';
import type { MediaBlob } from '../probe/probe';
import type { AnalyzeRequest, AnalyzeResponse } from '../workers/protocol';
import { analyzeBlob } from './analyzeBlob';

/** Runs clip analysis somewhere: a Web Worker (browsers) or this thread. */
export interface ClipAnalyzer {
  analyze(
    uri: string,
    file: MediaBlob,
    options: AnalyzeOptions,
    onProgress: (event: AnalyzeProgress) => void,
  ): Promise<ClipSignals>;
  /** Stops every running analysis; each rejects with E_CANCELLED. */
  cancel(): void;
}

/** The worker side of the protocol, as the main thread sees it. */
export type WorkerLike = {
  postMessage(message: AnalyzeRequest): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<AnalyzeResponse>) => void,
  ): void;
};

/**
 * Analysis on this thread (where Web Workers aren't available). No face
 * checks here: the face model runs in the worker only.
 */
export function createInlineAnalyzer(): ClipAnalyzer {
  let generation = 0;
  return {
    analyze(uri, file, options, onProgress) {
      const mine = generation;
      return analyzeBlob(uri, file, options, {
        onProgress,
        isCancelled: () => generation !== mine,
      });
    },
    cancel() {
      generation += 1;
    },
  };
}

/**
 * Analysis in a Web Worker: decoding never blocks the page. The worker is
 * made on first use and kept for the next clips.
 */
export function createWorkerAnalyzer(
  makeWorker: () => WorkerLike,
): ClipAnalyzer {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  const running = new Map<
    number,
    {
      resolve: (signals: ClipSignals) => void;
      reject: (error: MediaError) => void;
      onProgress: (event: AnalyzeProgress) => void;
    }
  >();

  const connect = (): WorkerLike => {
    if (worker) return worker;
    const w = makeWorker();
    w.addEventListener('message', ({ data }) => {
      const job = running.get(data.id);
      if (!job) return;
      if (data.type === 'progress') {
        job.onProgress(data.event);
        return;
      }
      running.delete(data.id);
      if (data.type === 'result') job.resolve(data.signals);
      else job.reject(new MediaError(data.code, data.message));
    });
    worker = w;
    return w;
  };

  return {
    analyze(uri, file, options, onProgress) {
      const id = nextId++;
      return new Promise<ClipSignals>((resolve, reject) => {
        running.set(id, { resolve, reject, onProgress });
        connect().postMessage({ type: 'analyze', id, uri, file, options });
      });
    },
    cancel() {
      for (const id of running.keys()) {
        worker?.postMessage({ type: 'cancel', id });
      }
    },
  };
}

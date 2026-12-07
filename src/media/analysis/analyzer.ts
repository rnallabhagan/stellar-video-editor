import type {
  AnalyzeOptions,
  AnalyzeProgress,
  ClipSignals,
} from 'stellar-core/types/media';
import { MediaError } from '../errors';
import type { MediaBlob } from '../probe/probe';
import type { AnalyzeRequest, AnalyzeResponse } from '../workers/protocol';
import { toWorker } from '../remote/remoteMedia';
import { analyzeBlob } from './analyzeBlob';
import { analyzeSong, type SongAnalysis } from '../beats/analyzeSong';
import type { BeatHints } from '../beats/hints';
import type { FaceAssets } from './faces/mediapipeFaces';

/** Runs clip analysis somewhere: a Web Worker (browsers) or this thread. */
export interface ClipAnalyzer {
  analyze(
    uri: string,
    file: MediaBlob,
    options: AnalyzeOptions,
    onProgress: (event: AnalyzeProgress) => void,
  ): Promise<ClipSignals>;
  /** Finds a song's beats and loudness (see `analyzeSong`). */
  analyzeSong(
    file: MediaBlob,
    options: SongOptions,
    onProgress?: (fraction: number) => void,
  ): Promise<SongAnalysis>;
  /** Stops every running analysis; each rejects with E_CANCELLED. */
  cancel(): void;
  /** Stops for good: running analyses reject and the worker ends. */
  dispose?(): void;
}

export type SongOptions = {
  /** The host's beat times, used when they check out. */
  hints?: BeatHints;
  /** Only this many seconds from the start are analysed. */
  maxSec?: number;
};

/** The worker side of the protocol, as the main thread sees it. */
export type WorkerLike = {
  postMessage(message: AnalyzeRequest, transfer?: Transferable[]): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<AnalyzeResponse>) => void,
  ): void;
  terminate?(): void;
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
    analyzeSong(file, options, onProgress) {
      const mine = generation;
      return analyzeSong(file, {
        ...options,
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
  faceAssets?: FaceAssets,
): ClipAnalyzer {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  type Job = {
    /** Settles the job with a final message; progress goes on. */
    onMessage: (data: AnalyzeResponse) => void;
    reject: (error: MediaError) => void;
    release: () => void;
  };
  const running = new Map<number, Job>();

  const connect = (): WorkerLike => {
    if (worker) return worker;
    const w = makeWorker();
    w.addEventListener('message', ({ data }) => {
      const job = running.get(data.id);
      if (!job) return;
      if (data.type === 'progress' || data.type === 'song-progress') {
        job.onMessage(data);
        return;
      }
      running.delete(data.id);
      job.release();
      if (data.type === 'error') {
        job.reject(new MediaError(data.code, data.message));
      } else {
        job.onMessage(data);
      }
    });
    worker = w;
    return w;
  };

  /** Sends [file] with the rest of the request; the job ends with its answer. */
  const start = <T>(
    file: MediaBlob,
    request: (
      id: number,
      media: ReturnType<typeof toWorker>['value'],
    ) => AnalyzeRequest,
    handle: (data: AnalyzeResponse, resolve: (value: T) => void) => void,
  ): Promise<T> => {
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      const sent = toWorker(file);
      running.set(id, {
        onMessage: data => handle(data, resolve),
        reject,
        release: sent.release,
      });
      connect().postMessage(request(id, sent.value), sent.transfer);
    });
  };

  return {
    analyze(uri, file, options, onProgress) {
      return start<ClipSignals>(
        file,
        (id, media) => ({
          type: 'analyze',
          id,
          uri,
          file: media,
          options,
          faceAssets,
        }),
        (data, resolve) => {
          if (data.type === 'progress') onProgress(data.event);
          else if (data.type === 'result') resolve(data.signals);
        },
      );
    },
    analyzeSong(file, options, onProgress) {
      return start<SongAnalysis>(
        file,
        (id, media) => ({ type: 'song', id, file: media, ...options }),
        (data, resolve) => {
          if (data.type === 'song-progress') onProgress?.(data.fraction);
          else if (data.type === 'song') resolve(data.analysis);
        },
      );
    },
    cancel() {
      for (const id of running.keys()) {
        worker?.postMessage({ type: 'cancel', id });
      }
    },
    dispose() {
      for (const job of running.values()) {
        job.release();
        job.reject(new MediaError('E_CANCELLED', 'The editor closed.'));
      }
      running.clear();
      worker?.terminate?.();
      worker = null;
    },
  };
}

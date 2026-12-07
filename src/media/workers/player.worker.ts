import { errorCodeOf } from '../errors';
import { openClipSource, type ClipSource } from '../player/clipSource';
import { createPlayback, type Playback } from '../player/playback';
import {
  createFrameRenderer,
  type FrameRenderer,
} from '../player/frameRenderer';
import { createCompositor, type Compositor } from '../render/compositor';
import { fromWorker, isRemote, type MediaBlob } from '../remote/remoteMedia';
import type { PlayerRequest, PlayerResponse } from './playerProtocol';

/**
 * The player's worker: owns the canvas (OffscreenCanvas + WebGL2) and the
 * clips' decoders, so decoding never blocks the page.
 */
const scope = self as unknown as {
  postMessage(message: PlayerResponse): void;
  onmessage: ((event: MessageEvent<PlayerRequest>) => void) | null;
};

let compositor: Compositor | null = null;
let renderer: FrameRenderer | null = null;
let playback: Playback | null = null;
/** The edit being shown (its timeline and output size). */
let lastLoad: Extract<PlayerRequest, { type: 'load' }> | null = null;
let files: Record<string, MediaBlob> = {};
const sources = new Map<string, Promise<ClipSource>>();

/** One decoder per file, opened on first use; a failed open is tried again next time. */
function sourceFor(uri: string): Promise<ClipSource> {
  let source = sources.get(uri);
  if (!source) {
    const file = files[uri];
    source = file
      ? openClipSource(file)
      : Promise.reject(new Error(`No file for ${uri}`));
    source.catch(() => sources.delete(uri));
    sources.set(uri, source);
  }
  return source;
}

/** Seeks run one at a time; while one runs, only the newest waiting one is kept. */
let waiting: { id: number; sec: number } | null = null;
let busy = false;

async function drainSeeks(): Promise<void> {
  busy = true;
  while (waiting) {
    const { id, sec } = waiting;
    waiting = null;
    try {
      if (renderer) await renderer.showAt(sec);
      scope.postMessage({ type: 'shown', id, sec, skipped: false });
    } catch (error) {
      fail(id, error);
    }
  }
  busy = false;
}

function fail(id: number, error: unknown): void {
  scope.postMessage({
    type: 'error',
    id,
    code: errorCodeOf(error) ?? 'E_RENDER',
    message: error instanceof Error ? error.message : String(error),
  });
}

scope.onmessage = ({ data: request }) => {
  switch (request.type) {
    case 'init':
      try {
        compositor = createCompositor(request.canvas);
      } catch (error) {
        fail(0, error);
      }
      return;
    case 'load': {
      playback?.stop();
      playback = null;
      if (!compositor) {
        fail(request.id, new Error('The player has no canvas.'));
        return;
      }
      const next: Record<string, MediaBlob> = {};
      for (const uri of request.keep) {
        if (uri in files) next[uri] = files[uri];
      }
      for (const [uri, value] of Object.entries(request.files)) {
        next[uri] = fromWorker(value);
      }
      // Files no longer in the edit (or sent again) are closed; the others stay open.
      for (const [uri, source] of sources) {
        if (next[uri] !== files[uri]) {
          void source.then(
            s => s.dispose(),
            () => undefined,
          );
          sources.delete(uri);
        }
      }
      for (const [uri, file] of Object.entries(files)) {
        if (next[uri] !== file && isRemote(file)) file.reader.close?.();
      }
      files = next;
      lastLoad = request;
      compositor.resize(request.width, request.height);
      renderer = createFrameRenderer(
        request.timeline,
        compositor,
        { width: request.width, height: request.height },
        sourceFor,
      );
      scope.postMessage({
        type: 'loaded',
        id: request.id,
        durationSec: renderer.plan.totalUs / 1e6,
      });
      return;
    }
    case 'play': {
      if (!compositor || !renderer || !lastLoad) {
        fail(request.id, new Error('Nothing to play.'));
        return;
      }
      playback?.stop();
      const { timeline, width, height } = lastLoad;
      const current: Playback = createPlayback({
        timeline,
        plan: renderer.plan,
        compositor,
        size: { width, height },
        sourceFor,
        trace: request.trace,
        onEnded: () => {
          if (playback === current) playback = null;
          scope.postMessage({ type: 'ended', id: 0, stats: current.stats() });
        },
      });
      playback = current;
      current.start(request.fromSec, request.clock);
      scope.postMessage({ type: 'playing', id: request.id });
      return;
    }
    case 'clock':
      playback?.setClock(request.clock);
      return;
    case 'pause': {
      const stopped = playback;
      playback = null;
      scope.postMessage({
        type: 'paused',
        id: request.id,
        sec: stopped ? stopped.stop() : 0,
        stats: stopped?.stats() ?? { drawn: 0, late: 0, trace: [], lateAt: [] },
      });
      return;
    }
    case 'seek':
      if (waiting) {
        scope.postMessage({
          type: 'shown',
          id: waiting.id,
          sec: waiting.sec,
          skipped: true,
        });
      }
      waiting = { id: request.id, sec: request.sec };
      if (!busy) void drainSeeks();
      return;
  }
};

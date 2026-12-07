import { ALL_FORMATS, CanvasSink, Input } from 'mediabunny';
import {
  MATCH_GRID_H,
  MATCH_GRID_W,
  bestMatch,
  matchScore,
  matchTimes,
} from 'stellar-core/engine/frameMatch';
import type { MatchFrameOptions } from 'stellar-core/types/media';
import { MediaError } from '../errors';
import { asMediaError, type MediaBlob } from '../probe/probe';
import { sourceOf } from '../remote/remoteMedia';

/** Frames are decoded this small, then averaged into the grid. */
const DECODE_W = 160;
const DECODE_H = 90;

/**
 * An RGBA picture ([width] × [height], 0–255) averaged into the match grid
 * (16 × 9 cells of r, g, b 0–1, row by row): each cell is the mean of the
 * pixels whose centres fall in it (Android FrameMatch `cells`).
 */
export function gridOf(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): number[] {
  const sums = new Array<number>(MATCH_GRID_W * MATCH_GRID_H * 3).fill(0);
  const counts = new Array<number>(MATCH_GRID_W * MATCH_GRID_H).fill(0);
  for (let y = 0; y < height; y++) {
    const cy = Math.min(
      MATCH_GRID_H - 1,
      Math.floor(((y + 0.5) * MATCH_GRID_H) / height),
    );
    for (let x = 0; x < width; x++) {
      const cx = Math.min(
        MATCH_GRID_W - 1,
        Math.floor(((x + 0.5) * MATCH_GRID_W) / width),
      );
      const cell = cy * MATCH_GRID_W + cx;
      const i = (y * width + x) * 4;
      sums[cell * 3] += rgba[i];
      sums[cell * 3 + 1] += rgba[i + 1];
      sums[cell * 3 + 2] += rgba[i + 2];
      counts[cell] += 1;
    }
  }
  return sums.map((s, i) => {
    const n = counts[Math.floor(i / 3)];
    return n > 0 ? s / n / 255 : 0;
  });
}

type Canvas = HTMLCanvasElement | OffscreenCanvas;

function gridOfCanvas(canvas: Canvas): number[] {
  const ctx = canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!ctx) throw new MediaError('E_DECODE', 'Can’t read the frame’s pixels.');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return gridOf(data, canvas.width, canvas.height);
}

async function openSink(
  file: MediaBlob,
): Promise<{ input: Input; sink: CanvasSink; start: number }> {
  const input = new Input({
    source: sourceOf(file),
    formats: ALL_FORMATS,
  });
  const video = await input.getPrimaryVideoTrack();
  if (!video) {
    input.dispose();
    throw new MediaError('E_UNSUPPORTED_CODEC', 'The file has no video.');
  }
  if (!(await video.canDecode())) {
    input.dispose();
    throw new MediaError(
      'E_UNSUPPORTED_CODEC',
      'This browser can’t decode this video.',
    );
  }
  const sink = new CanvasSink(video, {
    width: DECODE_W,
    height: DECODE_H,
    fit: 'fill',
    poolSize: 0,
  });
  return { input, sink, start: await video.getFirstTimestamp() };
}

/**
 * Match cut (Android FrameMatch.find): the time in clip B, searched every
 * step from [fromSec] to [toSec], whose frame looks most like clip A's at
 * [atSecA]; near-equal frames keep [preferSec].
 */
export async function matchFrameIn(
  fileA: MediaBlob,
  fileB: MediaBlob,
  options: MatchFrameOptions,
): Promise<{ sec: number; score: number }> {
  if (options.toSec < options.fromSec) {
    throw new MediaError('E_RENDER', 'Match: toSec before fromSec');
  }
  const inputs: Input[] = [];
  try {
    const a = await openSink(fileA);
    inputs.push(a.input);
    const frameA =
      (await a.sink.getCanvas(Math.max(options.atSecA, a.start))) ??
      (await a.sink.getCanvas(a.start));
    if (!frameA) throw new MediaError('E_DECODE', 'Match: no frame in clip A');
    const target = gridOfCanvas(frameA.canvas);

    const b = await openSink(fileB);
    inputs.push(b.input);
    const times = matchTimes(options.fromSec, options.toSec, options.stepSec);
    const candidates: { sec: number; score: number }[] = [];
    let k = 0;
    // One pass through clip B (times in order).
    for await (const frame of b.sink.canvasesAtTimestamps(
      times.map(t => Math.max(t, b.start)),
    )) {
      const sec = times[k];
      k += 1;
      if (frame) {
        candidates.push({
          sec,
          score: matchScore(target, gridOfCanvas(frame.canvas)),
        });
      }
    }
    const best = bestMatch(
      candidates,
      options.preferSec ?? options.fromSec,
      options.toSec - options.fromSec,
    );
    if (!best) throw new MediaError('E_DECODE', 'Match: no frames in clip B');
    return { sec: Math.round(best.sec * 1000) / 1000, score: best.score };
  } catch (error) {
    throw asMediaError(error);
  } finally {
    for (const input of inputs) input.dispose();
  }
}

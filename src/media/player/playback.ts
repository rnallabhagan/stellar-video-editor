import type { VideoSample } from 'mediabunny';
import type { Timeline } from 'stellar-core/types/timeline';
import type { Compositor } from '../render/compositor';
import {
  brightnessAt,
  layerSourceUs,
  segmentIndexAt,
  sourceUsAt,
  transitionAt,
  type EditPlan,
} from '../render/plan';
import type { ClockPoint } from './audioOut';
import type { ClipSource } from './clipSource';
import {
  drawClipFrame,
  drawTransition,
  fxAt,
  sourceUsOf,
} from './frameRenderer';
import { SegmentFeeder } from './segmentFeeder';

/** The next segment starts decoding this long before its cut (seamless cuts). */
const PREFETCH_US = 1_500_000;

/** A frame first shown during playback: when, and which (for checking sync). */
export type TracePoint = {
  atAbsMs: number;
  clipIndex: number;
  sourceSec: number;
};

export type PlaybackStats = {
  /** Frames drawn. */
  drawn: number;
  /** Display frames when the frame due wasn't decoded yet (the picture held). */
  late: number;
  trace: TracePoint[];
  /** With trace: the edit second of each late display frame. */
  lateAt: number[];
};

/**
 * Playing in the worker: every display frame, the edit time by the sound's
 * clock, the frame showing then (decoded ahead per segment, the next one
 * opened before its cut), drawn like the paused frame.
 */
export type Playback = {
  start: (fromSec: number, clock: ClockPoint) => void;
  /** A newer reading of the sound's clock (keeps the picture on it). */
  setClock: (clock: ClockPoint) => void;
  /** Stops; returns the edit second it stopped at. */
  stop: () => number;
  stats: () => PlaybackStats;
};

type Slot = {
  feeder: {
    frameAt: (sec: number) => VideoSample | null;
    close: () => void;
  } | null;
  closed: boolean;
};

const absNow = (): number => performance.timeOrigin + performance.now();

type FrameScope = {
  requestAnimationFrame?: (cb: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
};

/** Display frames in a worker (OffscreenCanvas), else ~60 a second. */
function frameLoop(): {
  request: (cb: () => void) => number;
  cancel: (id: number) => void;
} {
  const scope = globalThis as FrameScope;
  if (scope.requestAnimationFrame && scope.cancelAnimationFrame) {
    return {
      request: cb =>
        (scope.requestAnimationFrame as (cb: () => void) => number)(cb),
      cancel: id => (scope.cancelAnimationFrame as (id: number) => void)(id),
    };
  }
  return {
    request: cb => setTimeout(cb, 16) as unknown as number,
    cancel: id => clearTimeout(id),
  };
}

export function createPlayback({
  timeline,
  plan,
  compositor,
  size,
  sourceFor,
  onEnded,
  trace = false,
}: {
  timeline: Timeline;
  plan: EditPlan;
  compositor: Compositor;
  size: { width: number; height: number };
  sourceFor: (uri: string) => Promise<ClipSource>;
  onEnded: () => void;
  trace?: boolean;
}): Playback {
  const loop = frameLoop();
  const slots = new Map<number, Slot>();
  const stats: PlaybackStats = { drawn: 0, late: 0, trace: [], lateAt: [] };
  const totalSec = plan.totalUs / 1e6;
  let clock: ClockPoint = { editSec: 0, atAbsMs: absNow() };
  let fromSec = 0;
  let playing = false;
  let frameId = 0;
  let lastShown: VideoSample | null = null;

  const editNow = (): number =>
    Math.max(fromSec, clock.editSec + (absNow() - clock.atAbsMs) / 1000);

  /** Opens segment [i]'s frames from source second [fromSource]. */
  const ensure = (i: number, fromSource: number): void => {
    if (slots.has(i)) return;
    const seg = plan.top[i];
    const clip = timeline.clips[seg.clipIndex];
    const slot: Slot = { feeder: null, closed: false };
    slots.set(i, slot);
    void sourceFor(clip.uri).then(
      source => {
        if (slot.closed) return;
        if (seg.hold) {
          // A Freeze frame: one frame for the whole hold.
          let held: VideoSample | null = null;
          void source.frameAt(seg.startMs / 1000).then(s => {
            if (slot.closed) s?.close();
            else held = s;
          });
          slot.feeder = { frameAt: () => held, close: () => held?.close() };
        } else {
          // Past its out-point when a transition carries it on (a handle).
          const out = plan.transitions.find(t => t.aSeg === i);
          const endMs = seg.endMs + (out ? (out.endUs - out.cutUs) / 1000 : 0);
          slot.feeder = new SegmentFeeder(
            source.frames(fromSource, endMs / 1000),
          );
        }
      },
      () => undefined,
    ); // can't open: the picture holds
  };

  const closeSlot = (i: number): void => {
    const slot = slots.get(i);
    if (!slot) return;
    slot.closed = true;
    slot.feeder?.close();
    slots.delete(i);
  };

  const tick = (): void => {
    if (!playing) return;
    const edit = editNow();
    if (edit >= totalSec) {
      stopLoop();
      onEnded();
      return;
    }
    const timeUs = Math.round(edit * 1e6);
    const i = segmentIndexAt(plan.top, timeUs);
    const seg = plan.top[i];
    if (seg) {
      const timing = plan.timings[seg.clipIndex];
      const sourceSec = sourceUsAt(seg, timing, timeUs) / 1e6;
      ensure(i, sourceSec);
      const next = plan.top[i + 1];
      if (next && next.atMs * 1000 - timeUs < PREFETCH_US) {
        // From before its in-point when a transition brings it in early.
        const into = plan.transitions.find(t => t.bSeg === i + 1);
        const lead = into ? (into.cutUs - into.startUs) / 1e6 : 0;
        ensure(i + 1, Math.max(0, next.startMs / 1000 - lead));
      }
      const during = transitionAt(plan, timeUs);
      const keepA = during ? during.transition.aSeg : i;
      for (const k of [...slots.keys()]) {
        if (k < Math.min(i, keepA) || k > i + 1) closeSlot(k);
      }

      if (during) {
        const { transition: tr, progress } = during;
        const at = (layer: 'a' | 'b'): number => {
          const clip = timeline.clips[layer === 'a' ? tr.aClip : tr.bClip];
          return layerSourceUs(plan, tr, layer, timeUs, sourceUsOf(clip)) / 1e6;
        };
        ensure(tr.aSeg, at('a'));
        ensure(tr.bSeg, at('b'));
        const a = slots.get(tr.aSeg)?.feeder?.frameAt(at('a')) ?? null;
        const b = slots.get(tr.bSeg)?.feeder?.frameAt(at('b')) ?? null;
        if (a && b) {
          drawTransition(
            compositor,
            timeline,
            plan,
            tr,
            progress,
            a,
            b,
            size,
            timeUs,
          );
          stats.drawn += 1;
          lastShown = b;
        } else {
          stats.late += 1;
          if (trace) stats.lateAt.push(edit);
        }
        frameId = loop.request(tick);
        return;
      }

      const sample = slots.get(i)?.feeder?.frameAt(sourceSec) ?? null;
      if (sample) {
        drawClipFrame(
          compositor,
          sample,
          timeline.clips[seg.clipIndex],
          size,
          brightnessAt(plan, timeUs),
          fxAt(plan, seg.clipIndex, timeline.clips[seg.clipIndex], timeUs),
        );
        if (sample !== lastShown) {
          stats.drawn += 1;
          if (trace) {
            stats.trace.push({
              atAbsMs: absNow(),
              clipIndex: seg.clipIndex,
              sourceSec: sample.timestamp,
            });
          }
          lastShown = sample;
        }
      } else {
        stats.late += 1;
        if (trace) stats.lateAt.push(edit);
      }
    }
    frameId = loop.request(tick);
  };

  const stopLoop = (): void => {
    playing = false;
    loop.cancel(frameId);
    for (const k of [...slots.keys()]) closeSlot(k);
    lastShown = null;
  };

  return {
    start(from, startClock) {
      fromSec = from;
      clock = startClock;
      playing = true;
      frameId = loop.request(tick);
    },
    setClock(next) {
      clock = next;
    },
    stop() {
      const at = Math.min(editNow(), totalSec);
      stopLoop();
      return at;
    },
    stats: () => stats,
  };
}

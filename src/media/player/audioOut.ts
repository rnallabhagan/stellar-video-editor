import { ALL_FORMATS, AudioBufferSink, Input } from 'mediabunny';
import type { MediaBlob } from '../remote/remoteMedia';
import type { AudioPiece, AudioPlan } from '../render/audioPlan';
import { automationFor, sliceFor } from './audioSchedule';
import { sourceOf } from '../remote/remoteMedia';

/** Sound is scheduled this far ahead of what's heard (decode once, play smoothly). */
const LOOKAHEAD_SEC = 2;
/** First sound this long after Play: time for the decoders to warm up (measured: 0.15 s left the first frames late). */
const START_LEAD_SEC = 0.25;

/** An edit second and the moment (absolute ms: timeOrigin + now) it is heard. */
export type ClockPoint = { editSec: number; atAbsMs: number };

/**
 * The edit's sound through Web Audio, and the clock the picture follows
 * (the phone's players do the same: the audio clock leads). Lives on the
 * page: an AudioContext can't run in a worker.
 */
export type AudioOut = {
  load: (plan: AudioPlan, files: Record<string, MediaBlob>) => void;
  /**
   * Starts hearing the edit from [fromSec]. Call it from a click (browsers
   * only start sound after one). Returns where the picture should be.
   */
  play: (fromSec: number) => ClockPoint;
  stop: () => void;
  /** Where the edit is now by the sound (null when stopped). */
  clock: () => ClockPoint | null;
  /** The output everything goes through (volume, and checking what plays). */
  readonly master: GainNode | null;
  dispose: () => void;
};

const absNow = (): number => performance.timeOrigin + performance.now();

export function createAudioOut(): AudioOut {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let plan: AudioPlan = { pieces: [], totalSec: 0 };
  let files: Record<string, MediaBlob> = {};
  const sinks = new Map<
    string,
    Promise<{ sink: AudioBufferSink; input: Input } | null>
  >();
  let run = 0;
  let playing: { fromSec: number; startCtx: number } | null = null;
  const live = new Set<AudioScheduledSourceNode>();
  const gains: GainNode[] = [];

  /** One decoder per file; a file without sound gives null (as the phone: no error). */
  const sinkFor = (uri: string) => {
    let found = sinks.get(uri);
    if (!found) {
      const file = files[uri];
      found = (async () => {
        if (!file) return null;
        const input = new Input({
          source: sourceOf(file),
          formats: ALL_FORMATS,
        });
        const track = await input.getPrimaryAudioTrack();
        if (!track || !(await track.canDecode())) {
          input.dispose();
          return null;
        }
        return { sink: new AudioBufferSink(track), input };
      })().catch(() => null);
      sinks.set(uri, found);
    }
    return found;
  };

  const editNow = (): number =>
    ctx && playing ? playing.fromSec + (ctx.currentTime - playing.startCtx) : 0;

  /** Feeds one piece: decode its buffers, schedule each just ahead of time. */
  const feed = async (
    piece: AudioPiece,
    mine: number,
    gain: GainNode,
  ): Promise<void> => {
    const opened = await sinkFor(piece.uri);
    if (!opened || !ctx || !playing || run !== mine) return;
    const { fromSec, startCtx } = playing;
    const srcStart = piece.fromSec + Math.max(0, fromSec - piece.atSec);
    for await (const wb of opened.sink.buffers(srcStart, piece.toSec)) {
      if (run !== mine) return;
      // Don't decode far ahead of what's heard.
      const at = piece.atSec + (wb.timestamp - piece.fromSec);
      while (run === mine && at - editNow() > LOOKAHEAD_SEC) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      if (run !== mine || !ctx) return;
      const slice = sliceFor(wb, piece, fromSec, startCtx, ctx.currentTime);
      if (!slice) continue;
      const node = ctx.createBufferSource();
      node.buffer = wb.buffer;
      node.connect(gain);
      node.onended = () => live.delete(node);
      live.add(node);
      node.start(slice.when, slice.offset, slice.duration);
    }
  };

  const disconnectAll = (): void => {
    for (const node of live) {
      try {
        node.stop();
      } catch {
        // not started yet or already stopped
      }
    }
    live.clear();
    for (const g of gains) g.disconnect();
    gains.length = 0;
  };

  return {
    get master() {
      return master;
    },

    load(next, nextFiles) {
      plan = next;
      for (const [uri, opened] of sinks) {
        if (!(uri in nextFiles)) {
          void opened.then(o => o?.input.dispose());
          sinks.delete(uri);
        }
      }
      files = nextFiles;
    },

    play(fromSec) {
      // Made (and resumed) right here, inside the click: browsers allow sound then.
      if (!ctx) {
        ctx = new AudioContext({ latencyHint: 'playback' });
        master = ctx.createGain();
        master.connect(ctx.destination);
      }
      void ctx.resume();
      run += 1;
      const mine = run;
      disconnectAll();
      const startCtx = ctx.currentTime + START_LEAD_SEC;
      playing = { fromSec, startCtx };
      const toCtx = (sec: number): number => startCtx + (sec - fromSec);
      for (const piece of plan.pieces) {
        const end = piece.atSec + (piece.toSec - piece.fromSec);
        if (end <= fromSec) continue;
        const gain = ctx.createGain();
        for (const step of automationFor(
          piece.curve,
          Math.max(fromSec, piece.atSec),
        )) {
          const when = toCtx(step.sec);
          if (step.kind === 'set') gain.gain.setValueAtTime(step.gain, when);
          else gain.gain.linearRampToValueAtTime(step.gain, when);
        }
        gain.connect(master as GainNode);
        gains.push(gain);
        // A piece stopped by pause or dispose (its file closed) just ends.
        feed(piece, mine, gain).catch(() => undefined);
      }
      // Until the sound clock runs, the picture waits for the planned start.
      const latency = ctx.outputLatency || ctx.baseLatency || 0;
      return {
        editSec: fromSec,
        atAbsMs: absNow() + (START_LEAD_SEC + latency) * 1000,
      };
    },

    stop() {
      run += 1;
      playing = null;
      disconnectAll();
    },

    clock() {
      if (!ctx || !playing) return null;
      // What is coming out of the speakers now, and when (output latency included).
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime && ts.performanceTime) {
        return {
          editSec: playing.fromSec + (ts.contextTime - playing.startCtx),
          atAbsMs: performance.timeOrigin + ts.performanceTime,
        };
      }
      const latency = ctx.outputLatency || ctx.baseLatency || 0;
      return {
        editSec:
          playing.fromSec + (ctx.currentTime - latency - playing.startCtx),
        atAbsMs: absNow(),
      };
    },

    dispose() {
      run += 1;
      playing = null;
      disconnectAll();
      for (const opened of sinks.values())
        void opened.then(o => o?.input.dispose());
      sinks.clear();
      void ctx?.close();
      ctx = null;
      master = null;
    },
  };
}

import { ALL_FORMATS, AudioBufferSink, Input } from 'mediabunny';
import { automationFor, sliceFor } from '../player/audioSchedule';
import type { AudioPiece, AudioPlan } from './audioPlan';
import { sourceOf, type MediaBlob } from '../remote/remoteMedia';

/*
 * The edit's sound mixed a window at a time (owner 2026-12-02: a 12 min
 * long video sat at 9 % while one OfflineAudioContext held and rendered
 * the whole edit's PCM). Each window decodes only the source audio it
 * hears and is handed to the encoder before the next, so memory stays the
 * same for any length and the export moves steadily.
 */

/** Seconds of sound mixed at a time. */
export const SOUND_CHUNK_SEC = 10;

export type SoundWindow = { fromSec: number; toSec: number; frames: number };

/**
 * The edit's [totalSec] cut into windows of [chunkSec] in whole samples,
 * back to back (frames add up to the whole edit's, rounded up).
 */
export function soundWindows(
  totalSec: number,
  sampleRate: number,
  chunkSec: number = SOUND_CHUNK_SEC,
): SoundWindow[] {
  const total = Math.ceil(totalSec * sampleRate);
  const step = Math.max(1, Math.round(chunkSec * sampleRate));
  const out: SoundWindow[] = [];
  for (let start = 0; start < total; start += step) {
    const frames = Math.min(step, total - start);
    out.push({
      fromSec: start / sampleRate,
      toSec: (start + frames) / sampleRate,
      frames,
    });
  }
  return out;
}

/** The pieces heard in edit seconds [fromSec, toSec), with the source span each needs. */
export function piecesIn(
  pieces: readonly AudioPiece[],
  fromSec: number,
  toSec: number,
): { piece: AudioPiece; srcFrom: number; srcTo: number }[] {
  const out: { piece: AudioPiece; srcFrom: number; srcTo: number }[] = [];
  for (const piece of pieces) {
    const end = piece.atSec + (piece.toSec - piece.fromSec);
    if (piece.atSec >= toSec || end <= fromSec) continue;
    out.push({
      piece,
      srcFrom: piece.fromSec + Math.max(0, fromSec - piece.atSec),
      srcTo: Math.min(piece.toSec, piece.fromSec + (toSec - piece.atSec)),
    });
  }
  return out;
}

export type SoundMixer = {
  /** The next window mixed, or null after the last. */
  next: () => Promise<AudioBuffer | null>;
  /** Edit seconds mixed so far. */
  readonly doneSec: number;
  dispose: () => void;
};

type Opened = { input: Input; sink: AudioBufferSink | null };

/**
 * Mixes [plan] window by window, as `mixSound` did for the whole edit:
 * each piece's buffers placed with `sliceFor`, its gain curve with
 * `automationFor`, both relative to the window's start. Files are opened
 * once; [step] guards every wait (the export's watchdog).
 */
export function createSoundMixer(
  plan: AudioPlan,
  resolveFile: (uri: string) => Promise<MediaBlob>,
  sampleRate: number,
  step: <T>(p: Promise<T>) => Promise<T>,
): SoundMixer {
  const windows =
    plan.pieces.length > 0 && plan.totalSec > 0
      ? soundWindows(plan.totalSec, sampleRate)
      : [];
  const files = new Map<string, Promise<Opened>>();
  const open = (uri: string): Promise<Opened> => {
    let f = files.get(uri);
    if (!f) {
      f = (async () => {
        const input = new Input({
          source: sourceOf(await resolveFile(uri)),
          formats: ALL_FORMATS,
        });
        const track = await input.getPrimaryAudioTrack();
        const sink =
          track && (await track.canDecode())
            ? new AudioBufferSink(track)
            : null;
        return { input, sink };
      })();
      files.set(uri, f);
    }
    return f;
  };
  let index = 0;
  let doneSec = 0;

  return {
    get doneSec() {
      return doneSec;
    },
    async next() {
      const w = windows[index];
      if (!w) return null;
      index += 1;
      const mix = new OfflineAudioContext(2, w.frames, sampleRate);
      for (const { piece, srcFrom, srcTo } of piecesIn(
        plan.pieces,
        w.fromSec,
        w.toSec,
      )) {
        const { sink } = await step(open(piece.uri));
        if (!sink || srcTo <= srcFrom) continue; // no sound: silence
        const gain = mix.createGain();
        for (const s of automationFor(piece.curve, w.fromSec)) {
          const at = Math.max(0, s.sec - w.fromSec);
          if (s.kind === 'set') gain.gain.setValueAtTime(s.gain, at);
          else gain.gain.linearRampToValueAtTime(s.gain, at);
        }
        gain.connect(mix.destination);
        const buffers = sink.buffers(srcFrom, srcTo);
        try {
          for (;;) {
            const got = await step(buffers.next());
            if (got.done) break;
            const slice = sliceFor(got.value, piece, w.fromSec, 0, 0);
            if (!slice) continue;
            const node = mix.createBufferSource();
            node.buffer = got.value.buffer;
            node.connect(gain);
            node.start(slice.when, slice.offset, slice.duration);
          }
        } finally {
          await buffers.return(undefined);
        }
      }
      const out = await step(mix.startRendering());
      doneSec = w.toSec;
      return out;
    },
    dispose() {
      for (const f of files.values()) {
        void f.then(x => x.input.dispose()).catch(() => undefined);
      }
    },
  };
}

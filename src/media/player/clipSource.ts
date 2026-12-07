import {
  ALL_FORMATS,
  Input,
  VideoSampleSink,
  type VideoSample,
} from 'mediabunny';
import { MediaError } from '../errors';
import { sourceOf, type MediaBlob } from '../remote/remoteMedia';

/** One clip file opened for frames (kept while the edit uses it). */
export type ClipSource = {
  /** The frame showing at source second [sec] (null before the first one). */
  frameAt: (sec: number) => Promise<VideoSample | null>;
  /** Frames in order from the one showing at [fromSec] until [toSec]. */
  frames: (fromSec: number, toSec: number) => AsyncGenerator<VideoSample>;
  /** A reader for times that mostly go forward (the export): see `FrameReader`. */
  reader: () => FrameReader;
  dispose: () => void;
};

/**
 * Frames at times that go forward, decoded once each by one running
 * decoder. `frameAt` per frame starts a decoder at the key frame before
 * every time asked (a whole GOP of decoding per output frame: phone
 * footage with long GOPs made the export crawl, owner 2026-12-02); this
 * keeps one stream and steps it along. A time before the last one, or
 * more than JUMP_SEC ahead, starts the stream again there.
 */
export type FrameReader = {
  /** The frame showing at [sec] (the caller closes it), null past the end. */
  frameAt: (sec: number) => Promise<VideoSample | null>;
  close: () => Promise<void>;
};

const JUMP_SEC = 3;
const EPS = 1e-6;

export function frameReader(
  samples: (fromSec: number) => AsyncGenerator<VideoSample>,
): FrameReader {
  let it: AsyncGenerator<VideoSample> | null = null;
  let current: VideoSample | null = null;
  let next: VideoSample | null = null;
  let ended = false;
  let last = -Infinity;
  const close = async (): Promise<void> => {
    current?.close();
    next?.close();
    current = null;
    next = null;
    const was = it;
    it = null;
    await was?.return(undefined);
  };
  const pull = async (): Promise<VideoSample | null> => {
    if (!it || ended) return null;
    const step = await it.next();
    if (step.done) {
      ended = true;
      return null;
    }
    return step.value;
  };
  return {
    async frameAt(sec) {
      const t = Math.max(0, sec);
      if (
        !it ||
        t < last - EPS ||
        (current !== null && t - current.timestamp > JUMP_SEC)
      ) {
        await close();
        it = samples(t);
        ended = false;
        current = await pull();
      }
      last = t;
      for (;;) {
        if (!next) next = await pull();
        if (!next || next.timestamp > t + EPS) break;
        current?.close();
        current = next;
        next = null;
      }
      return current ? current.clone() : null;
    },
    close,
  };
}

export async function openClipSource(file: MediaBlob): Promise<ClipSource> {
  const input = new Input({
    source: sourceOf(file),
    formats: ALL_FORMATS,
  });
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) {
    input.dispose();
    throw new MediaError(
      'E_UNSUPPORTED_CODEC',
      'This browser can’t decode this video.',
    );
  }
  const sink = new VideoSampleSink(track);
  return {
    frameAt: sec => sink.getSample(Math.max(0, sec)),
    frames: (fromSec, toSec) => sink.samples(Math.max(0, fromSec), toSec),
    reader: () => frameReader(from => sink.samples(from)),
    dispose: () => input.dispose(),
  };
}

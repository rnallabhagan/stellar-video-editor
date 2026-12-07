import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  canEncodeAudio,
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
  type VideoSample,
} from 'mediabunny';
import { outputSize } from 'stellar-core/engine/frame';
import type { Timeline } from 'stellar-core/types/timeline';
import { videoBitrate, type ExportHeight } from 'stellar-core/utils/exportSize';
import { MediaError } from '../errors';
import type { MediaBlob } from '../remote/remoteMedia';
import {
  openClipSource,
  type ClipSource,
  type FrameReader,
} from '../player/clipSource';
import { createFrameRenderer } from '../player/frameRenderer';
import { audioPlan } from './audioPlan';
import { createSoundMixer, SOUND_CHUNK_SEC } from './soundChunks';
import { createCompositor } from './compositor';
import { drawTexts } from './textDraw';

/*
 * The finished video, made in the browser: every frame
 * drawn by the player's compositor (looks, effects, the end fade) with the
 * texts on top, encoded H.264 with WebCodecs and muxed to MP4 by
 * mediabunny; the sound mixed from the same audio plan as the player,
 * ten seconds at a time alongside the picture (soundChunks), encoded AAC.
 * Faster than real time where the encoder is in
 * hardware. Transitions draw on two layers, as in the web player.
 */

export type ExportProgress = { progress: number; editSec: number };

/** The parts of a FileSystemWritableFileStream the export uses. */
export type ExportFile = {
  write: (chunk: StreamTargetChunk) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
};

export type WebExportOptions = {
  height: ExportHeight;
  fps: 30 | 60;
  /** The file behind an edit uri (picked videos and bundled music). */
  resolveFile: (uri: string) => Promise<MediaBlob>;
  onProgress?: (p: ExportProgress) => void;
  signal?: AbortSignal;
  /**
   * Where to write the file as it is made (the save dialog's
   * FileSystemWritableFileStream): long edits never sit whole in memory.
   * Kept only when the export finishes (aborted otherwise, so no broken
   * file is left). Without it the file comes back as a Blob.
   */
  file?: ExportFile;
  /** Seconds without any step finishing before the export gives up (E_TIMEOUT). */
  stallSec?: number;
};

const STALL_SEC = 20;

const SAMPLE_RATE = 48_000;

const cancelled = (): MediaError =>
  new MediaError('E_CANCELLED', 'Export cancelled');

/**
 * [step] unless it takes more than [stallSec] (E_TIMEOUT, saying where) or
 * the export is cancelled first: a decoder or encoder that never answers
 * (owner's "export hangs") becomes an error, and Cancel always works.
 */
export function guarded<T>(
  step: Promise<T>,
  stallSec: number,
  what: () => string,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelled());
      return;
    }
    const timer = setTimeout(
      () =>
        reject(
          new MediaError(
            'E_TIMEOUT',
            `Nothing happened for ${stallSec} s while ${what()}.`,
          ),
        ),
      stallSec * 1000,
    );
    const onAbort = (): void => reject(cancelled());
    signal?.addEventListener('abort', onAbort, { once: true });
    step.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
  });
}

/**
 * The edit as an MP4 file (a Blob, or written to [writable]). Rejects
 * E_CANCELLED, E_UNSUPPORTED_CODEC, E_TIMEOUT (stalled) or E_RENDER.
 */
export async function exportEdit(
  timeline: Timeline,
  {
    height,
    fps,
    resolveFile,
    onProgress,
    signal,
    file,
    stallSec = STALL_SEC,
  }: WebExportOptions,
): Promise<Blob | null> {
  const { width, height: h } = outputSize(timeline.aspect, height);
  if (!(await canEncodeVideo('avc', { width, height: h }))) {
    throw new MediaError(
      'E_UNSUPPORTED_CODEC',
      'This browser can’t encode H.264 video.',
    );
  }
  if (
    !(await canEncodeAudio('aac', {
      numberOfChannels: 2,
      sampleRate: 48_000,
      bitrate: 128_000,
    }))
  ) {
    throw new MediaError(
      'E_UNSUPPORTED_CODEC',
      'This browser can’t encode AAC audio.',
    );
  }
  const size = { width, height: h };

  // Pictures: the player's renderer on a canvas of its own, texts on top.
  const gl = new OffscreenCanvas(width, h);
  const compositor = createCompositor(gl);
  compositor.resize(width, h);
  const sources = new Map<string, Promise<ClipSource>>();
  const sourceFor = (uri: string): Promise<ClipSource> => {
    let s = sources.get(uri);
    if (!s) {
      s = resolveFile(uri).then(openClipSource);
      sources.set(uri, s);
    }
    return s;
  };
  // One forward reader per clip (each clip's source times only go forward
  // as the edit plays), closed once the export is past that clip.
  const readers = new Map<number, Promise<FrameReader>>();
  const frameOf = async (
    clipIndex: number,
    sec: number,
  ): Promise<VideoSample | null> => {
    for (const [i, reader] of readers) {
      if (i < clipIndex - 1) {
        readers.delete(i);
        void reader.then(x => x.close()).catch(() => undefined);
      }
    }
    let reader = readers.get(clipIndex);
    if (!reader) {
      reader = sourceFor(timeline.clips[clipIndex].uri).then(x => x.reader());
      readers.set(clipIndex, reader);
    }
    return (await reader).frameAt(sec);
  };
  const renderer = createFrameRenderer(
    timeline,
    compositor,
    size,
    sourceFor,
    frameOf,
  );
  const frame = new OffscreenCanvas(width, h);
  const ctx = frame.getContext('2d');
  if (!ctx) throw new MediaError('E_RENDER', 'No 2D canvas.');

  // mediabunny closes its stream on cancel too: only a finished file is
  // closed (kept), anything else is aborted.
  let failed = false;
  const writable = file
    ? new WritableStream<StreamTargetChunk>({
        write: chunk => file.write(chunk),
        close: () => (failed ? file.abort() : file.close()),
        abort: () => file.abort(),
      })
    : null;
  const output = new Output({
    // Streamed: the index goes at the end (players read it there too).
    format: new Mp4OutputFormat({ fastStart: writable ? false : 'in-memory' }),
    target: writable
      ? new StreamTarget(writable, { chunked: true })
      : new BufferTarget(),
  });
  const video = new CanvasSource(frame, {
    codec: 'avc',
    bitrate: videoBitrate({ height, fps, quality: 'standard' }),
  });
  output.addVideoTrack(video, { frameRate: fps });
  const audio = new AudioBufferSource({ codec: 'aac', bitrate: 128_000 });
  output.addAudioTrack(audio);

  let at = 0;
  const where = (doing: string) => (): string =>
    `${doing} at ${at.toFixed(1)} s of the edit`;
  const totalSec = renderer.plan.totalUs / 1e6;
  // Every wait is one small step (a frame, a sound window), so the
  // watchdog is simply "nothing finished for stallSec".
  const step = <T>(p: Promise<T>, doing: string): Promise<T> =>
    guarded(p, stallSec, where(doing), signal);
  const mixer = createSoundMixer(
    audioPlan(timeline, renderer.plan),
    resolveFile,
    SAMPLE_RATE,
    <T>(p: Promise<T>) => step(p, 'mixing the sound'),
  );
  /** Sound mixed and encoded up to [sec] (a window ahead of the picture). */
  const soundTo = async (sec: number): Promise<void> => {
    while (mixer.doneSec < sec) {
      const chunk = await mixer.next();
      if (!chunk) break;
      await step(audio.add(chunk), 'encoding the sound');
    }
  };
  try {
    await step(output.start(), 'starting the file');
    const frames = Math.max(1, Math.round(totalSec * fps));

    for (let i = 0; i < frames; i += 1) {
      if (signal?.aborted) throw cancelled();
      const sec = i / fps;
      at = sec;
      await soundTo(Math.min(totalSec, sec + SOUND_CHUNK_SEC));
      await step(renderer.showAt(sec), 'reading the clips’ frames');
      ctx.drawImage(gl, 0, 0);
      drawTexts(ctx, timeline.overlays, sec, width, h);
      await step(video.add(sec, 1 / fps), 'encoding the picture');
      onProgress?.({ progress: (i + 1) / frames, editSec: sec });
    }
    await soundTo(Infinity);
    audio.close();
    video.close();
    await step(output.finalize(), 'finishing the file');
    if (writable) return null;
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) throw new MediaError('E_RENDER', 'The encoder wrote nothing.');
    return new Blob([buffer], { type: 'video/mp4' });
  } catch (error) {
    failed = true;
    await output.cancel().catch(() => undefined);
    if (file) await file.abort().catch(() => undefined);
    throw error instanceof MediaError
      ? error
      : new MediaError(
          'E_RENDER',
          error instanceof Error ? error.message : String(error),
        );
  } finally {
    mixer.dispose();
    for (const reader of readers.values()) {
      void reader.then(x => x.close()).catch(() => undefined);
    }
    compositor.dispose();
    for (const s of sources.values()) {
      void s.then(x => x.dispose()).catch(() => undefined);
    }
  }
}

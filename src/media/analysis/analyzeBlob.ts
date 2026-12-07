import {
  ALL_FORMATS,
  AudioSampleSink,
  Input,
  VideoSampleSink,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny';
import type {
  AnalyzeOptions,
  AnalyzeProgress,
  ClipSignals,
} from 'stellar-core/types/media';
import { MediaError } from '../errors';
import { asMediaError, probeBlob, type MediaBlob } from '../probe/probe';
import { WEB_ANALYZER_VERSION } from './analyzerVersion';
import { AudioWindows } from './audioWindows';
import { FaceChecks } from './faces/faceChecks';
import type { FaceFinder, FaceFinderFactory } from './faces/faceFinder';
import type { FaceTrack } from './faces/faceMeasure';
import { lumaOfSample } from './frameLuma';
import { scaleFrame } from './luma';
import { ProgressReporter } from './progressReporter';
import { FrameSpacing, VisualTrack, round4 } from './visualSignals';
import { sourceOf } from '../remote/remoteMedia';

/** Very long clips: half the sample rate, to stay in the time budget. */
const LONG_CLIP_SEC = 600;

export type AnalyzeHooks = {
  onProgress?: (event: AnalyzeProgress) => void;
  /** Checked between frames; true stops with E_CANCELLED. */
  isCancelled?: () => boolean;
  /**
   * Where faces are found: the analysis worker hands in MediaPipe. Without
   * one, the clip has no face checks (empty face arrays).
   */
  faceFinder?: FaceFinderFactory;
};

/**
 * Analyses one clip into ClipSignals: the browser's Analyzer
 * (↔ Analyzer.kt / Analyzer.swift). Decodes the whole video once with
 * WebCodecs, keeping a frame every 1/fps (the iOS rule), and the audio
 * alongside. Faces are checked on the 480 px frame at most faceFps times a
 * second; if the finder can't load or fails part way, the clip has no face
 * checks at all (empty face arrays), as on the phone.
 */
export async function analyzeBlob(
  uri: string,
  file: MediaBlob,
  options: AnalyzeOptions,
  hooks: AnalyzeHooks = {},
): Promise<ClipSignals> {
  const info = await probeBlob(file);
  const cancelled = hooks.isCancelled ?? (() => false);
  const progress = new ProgressReporter(
    uri,
    hooks.onProgress ?? (() => undefined),
  );
  const fps = info.durationSec > LONG_CLIP_SEC ? 1 : options.sampleFps;
  const input = new Input({
    source: sourceOf(file),
    formats: ALL_FORMATS,
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new MediaError('E_UNSUPPORTED_CODEC', 'No video track.');
    const audioTrack = await input.getPrimaryAudioTrack();
    // Standard editing mode never loads or runs the face model.
    const finder =
      hooks.faceFinder && options.faces !== false
        ? await loadFaceFinder(hooks.faceFinder)
        : null;
    const [{ visual, faces }, sound] = await Promise.all([
      frameSignals(
        video,
        info.rotation,
        fps,
        info.durationSec,
        options,
        finder,
        cancelled,
        progress,
      ),
      audioSignals(
        audioTrack,
        options.audioWindowSec,
        info.durationSec,
        cancelled,
        progress,
      ),
    ]);
    if (cancelled()) throw cancelledError();
    progress.done();
    return {
      analyzerVersion: WEB_ANALYZER_VERSION,
      uri,
      durationSec: info.durationSec,
      width: info.width,
      height: info.height,
      rotation: info.rotation,
      createdAtMs: info.createdAtMs,
      frameTimes: round4(visual.frameTimes),
      motion: round4(visual.motion),
      motionX: round4(visual.motionX),
      motionY: round4(visual.motionY),
      blur: round4(visual.blur),
      brightness: round4(visual.brightness),
      clipped: round4(visual.clipped),
      sceneCuts: round4(visual.sceneCuts),
      faceTimes: round4(faces.times),
      faceCount: faces.count,
      faceArea: round4(faces.area),
      smile: round4(faces.smile),
      faceX: round4(faces.x),
      faceY: round4(faces.y),
      audioTimes: round4(sound.times),
      rms: round4(sound.rms),
      peak: round4(sound.peak),
      hasAudio: sound.hasAudio,
    };
  } catch (error) {
    throw asMediaError(error);
  } finally {
    input.dispose();
  }
}

function cancelledError(): MediaError {
  return new MediaError('E_CANCELLED', 'Analysis cancelled');
}

/** The face finder, or null when it can't load (the clip then has no faces). */
async function loadFaceFinder(
  make: FaceFinderFactory,
): Promise<FaceFinder | null> {
  try {
    return await make();
  } catch {
    return null;
  }
}

/**
 * Frames are scaled once to the face size (480 px), then to the 256 px
 * copy the visual signals use (the phone's two steps). Faces are found on
 * the 480 px frame turned upright.
 */
async function frameSignals(
  video: InputVideoTrack,
  rotation: number,
  fps: number,
  durationSec: number,
  options: AnalyzeOptions,
  finder: FaceFinder | null,
  cancelled: () => boolean,
  progress: ProgressReporter,
): Promise<{ visual: VisualTrack; faces: FaceTrack }> {
  if (!(await video.canDecode())) {
    throw new MediaError(
      'E_UNSUPPORTED_CODEC',
      'This browser can’t decode this video.',
    );
  }
  const track = new VisualTrack(rotation);
  const spacing = new FrameSpacing(fps);
  const faces = new FaceChecks(finder, options.faceFps, rotation);
  const maxSide = Math.max(options.frameWidth, options.faceFrameWidth);
  for await (const sample of new VideoSampleSink(video).samples()) {
    try {
      if (cancelled()) throw cancelledError();
      const t = sample.timestamp;
      if (!Number.isFinite(t) || !spacing.keep(t)) continue;
      if (durationSec > 0) progress.setVideo(t / durationSec);
      const luma = await lumaOfSample(sample, maxSide);
      track.add(t, scaleFrame(luma, options.frameWidth));
      faces.offer(t, luma);
    } finally {
      sample.close();
    }
  }
  return { visual: track, faces: faces.result() };
}

type Sound = {
  times: number[];
  rms: number[];
  peak: number[];
  hasAudio: boolean;
};
const NO_SOUND: Sound = { times: [], rms: [], peak: [], hasAudio: false };

/**
 * The frames of a decoded audio sample that are really played: those
 * from 0 s to the track's end. AAC files start with encoder "priming"
 * (about 1024 samples before 0 s) and pad the end; the phone's readers and
 * ffmpeg drop both, so the loudness windows line up with the picture.
 * null when nothing of the sample is played.
 */
export function playedFrames(
  timestampSec: number,
  sampleRate: number,
  frames: number,
  endSec: number,
): { first: number; count: number } | null {
  const first = Math.max(0, Math.ceil(-timestampSec * sampleRate - 1e-6));
  const last = Math.min(
    frames,
    Math.floor((endSec - timestampSec) * sampleRate + 1e-6),
  );
  return last > first ? { first, count: last - first } : null;
}

/** A missing or undecodable audio track is not an error (as on the phone). */
async function audioSignals(
  audio: InputAudioTrack | null,
  windowSec: number,
  durationSec: number,
  cancelled: () => boolean,
  progress: ProgressReporter,
): Promise<Sound> {
  try {
    if (!audio || !(await audio.canDecode())) return NO_SOUND;
    const endSec = await audio.computeDuration();
    let windows: AudioWindows | null = null;
    for await (const sample of new AudioSampleSink(audio).samples()) {
      try {
        if (cancelled()) throw cancelledError();
        const span = playedFrames(
          sample.timestamp,
          sample.sampleRate,
          sample.numberOfFrames,
          endSec,
        );
        if (!span) continue;
        windows ??= new AudioWindows(
          sample.sampleRate,
          windowSec,
          Math.max(0, sample.timestamp + span.first / sample.sampleRate),
        );
        const copy = {
          planeIndex: 0,
          format: 'f32',
          frameOffset: span.first,
          frameCount: span.count,
        } as const;
        const data = new Float32Array(sample.allocationSize(copy) / 4);
        sample.copyTo(data, copy);
        windows.addFloat(data, sample.numberOfChannels);
        if (durationSec > 0) progress.setAudio(sample.timestamp / durationSec);
      } finally {
        sample.close();
      }
    }
    if (!windows) return NO_SOUND;
    windows.finish();
    return {
      times: windows.times,
      rms: windows.rms,
      peak: windows.peak,
      hasAudio: true,
    };
  } catch (error) {
    if (error instanceof MediaError && error.code === 'E_CANCELLED')
      throw error;
    return NO_SOUND;
  } finally {
    progress.setAudio(1);
  }
}

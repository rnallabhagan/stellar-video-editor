import { ALL_FORMATS, AudioSampleSink, Input } from 'mediabunny';
import { MediaError } from '../errors';
import { asMediaError, type MediaBlob } from '../probe/probe';
import { sourceOf } from '../remote/remoteMedia';
import { playedFrames } from '../analysis/analyzeBlob';
import {
  BEAT_RATE,
  OnsetTracker,
  gridFromEnvelopes,
  type BeatGridResult,
} from './beatTrack';
import { gridFromHints, type BeatHints } from './hints';
import { MonoResampler } from './resample';

/**
 * Changes whenever the beat analysis would give different results, so
 * saved grids from an older version are made again.
 */
export const SONG_ANALYZER_VERSION = 1;

export type SongAnalysis = BeatGridResult & {
  analyzerVersion: number;
  /** The beats came from the host's hints, not from the sound. */
  fromHints: boolean;
  /** Why the host's hints weren't used (the beats were found instead). */
  hintProblem?: string;
};

export type SongHooks = {
  /** 0–1, at most every few hundred milliseconds of sound. */
  onProgress?: (fraction: number) => void;
  /** Checked between blocks of sound; true stops with E_CANCELLED. */
  isCancelled?: () => boolean;
  /** Only this many seconds from the start are analysed. */
  maxSec?: number;
  /** The host's beat times: when usable, only loudness is measured. */
  hints?: BeatHints;
};

/** What a song's headers say, read without decoding it. */
export type SongFacts = { durationSec: number; sizeBytes: number };

/**
 * A song's length, from its headers only (a few small reads for a URL
 * song). Rejects when it has no sound or this browser can't decode it.
 */
export async function songFacts(file: MediaBlob): Promise<SongFacts> {
  const input = new Input({ source: sourceOf(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new MediaError('E_DECODE', 'This file has no sound.');
    if (!(await track.canDecode())) {
      throw new MediaError(
        'E_UNSUPPORTED_CODEC',
        `This browser can't decode ${track.codec ?? 'this'} audio.`,
      );
    }
    return { durationSec: await track.computeDuration(), sizeBytes: file.size };
  } catch (error) {
    throw asMediaError(error);
  } finally {
    input.dispose();
  }
}

/**
 * Finds the beats of a song: decodes it a block at a time (WebCodecs),
 * mixes it to mono at 22.05 kHz and feeds the beat tracker, so memory
 * stays small however long the song. Works on the page and in workers
 * (no Web Audio needed). URL songs are read with Range requests.
 */
export async function analyzeSong(
  file: MediaBlob,
  hooks: SongHooks = {},
): Promise<SongAnalysis> {
  const cancelled = hooks.isCancelled ?? (() => false);
  const input = new Input({ source: sourceOf(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new MediaError('E_DECODE', 'This file has no sound.');
    if (!(await track.canDecode())) {
      throw new MediaError(
        'E_UNSUPPORTED_CODEC',
        `This browser can't decode ${track.codec ?? 'this'} audio.`,
      );
    }
    const fileEnd = await track.computeDuration();
    const endSec = Math.min(fileEnd, hooks.maxSec ?? Infinity);
    const checked = hooks.hints ? gridFromHints(hooks.hints, endSec) : null;
    const hinted = checked && 'grid' in checked ? checked.grid : null;
    const hintProblem =
      checked && 'problem' in checked ? checked.problem : undefined;
    const tracker = new OnsetTracker(!hinted);
    let resampler: MonoResampler | null = null;
    let reported = 0;
    for await (const sample of new AudioSampleSink(track).samples(0, endSec)) {
      try {
        if (cancelled()) throw new MediaError('E_CANCELLED', 'Cancelled');
        const span = playedFrames(
          sample.timestamp,
          sample.sampleRate,
          sample.numberOfFrames,
          endSec,
        );
        if (!span) continue;
        if (!resampler) {
          resampler = new MonoResampler(sample.sampleRate, BEAT_RATE);
          // Sound that starts late: the silence before it counts too, so
          // beat times stay times in the song.
          const startSec = sample.timestamp + span.first / sample.sampleRate;
          const silence = Math.round(Math.max(0, startSec) * BEAT_RATE);
          if (silence > 0) tracker.push(new Float32Array(silence));
        }
        const copy = {
          planeIndex: 0,
          format: 'f32',
          frameOffset: span.first,
          frameCount: span.count,
        } as const;
        const data = new Float32Array(sample.allocationSize(copy) / 4);
        sample.copyTo(data, copy);
        tracker.push(resampler.push(data, sample.numberOfChannels));
        const done = sample.timestamp / endSec;
        if (hooks.onProgress && done - reported >= 0.02) {
          reported = done;
          hooks.onProgress(Math.min(1, done));
        }
      } finally {
        sample.close();
      }
    }
    if (!resampler) throw new MediaError('E_DECODE', 'This file has no sound.');
    hooks.onProgress?.(1);
    const measured = gridFromEnvelopes(tracker.finish());
    return {
      ...(hinted ? { ...hinted, loudness: measured.loudness } : measured),
      analyzerVersion: SONG_ANALYZER_VERSION,
      fromHints: hinted !== null,
      ...(hintProblem ? { hintProblem } : {}),
    };
  } catch (error) {
    throw asMediaError(error);
  } finally {
    input.dispose();
  }
}

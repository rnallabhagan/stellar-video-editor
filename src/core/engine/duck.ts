import type { ClipSignals } from '../types/signals';
import type { EnvelopePoint, Timeline } from '../types/timeline';
import { editSecOf, speedOf } from './edit';
import { toDb } from './longEdit';

/**
 * Music ducking (Phase 15): the music goes down while the clips' own sound
 * has speech in it and comes back up between lines. Built from the clips'
 * audio loudness, as a gain envelope on edit time that native applies to
 * the music (Android GainProcessor, iOS volume ramps). Pure.
 */
export type DuckOptions = {
  /** Clip sound louder than this (RMS, dBFS) counts as talking. */
  thresholdDb: number;
  /** Music level while talking, linear (0.25 ≈ −12 dB). */
  duckGain: number;
  /** Ramp down / up, seconds. */
  rampSec: number;
  /** Gaps shorter than this between talking stay ducked, seconds. */
  holdSec: number;
};

export const DEFAULT_DUCK: DuckOptions = {
  thresholdDb: -35,
  duckGain: 0.25,
  rampSec: 0.3,
  holdSec: 0.8,
};

type Span = { a: number; b: number };

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** Talking stretches of the edit, edit seconds, merged across short gaps. */
export function speechSpans(
  timeline: Pick<Timeline, 'clips' | 'keepOriginalAudio'>,
  signals: readonly ClipSignals[],
  opts: DuckOptions = DEFAULT_DUCK,
): Span[] {
  if (!timeline.keepOriginalAudio) return [];
  const spans: Span[] = [];
  let at = 0;
  timeline.clips.forEach(clip => {
    const s = signals.find(x => x.uri === clip.uri);
    const speed = speedOf(clip);
    const muted = (clip.volume ?? 1) <= 0;
    if (s?.hasAudio && !muted && clip.kind !== 'photo') {
      const win =
        s.audioTimes.length > 1 ? s.audioTimes[1] - s.audioTimes[0] : 0.5;
      s.audioTimes.forEach((t, i) => {
        const from = Math.max(t, clip.inSec);
        const to = Math.min(t + win, clip.outSec);
        if (to <= from || toDb(s.rms[i] ?? 0) < opts.thresholdDb) return;
        spans.push({
          a: at + (from - clip.inSec) / speed,
          b: at + (to - clip.inSec) / speed,
        });
      });
    }
    at += editSecOf(clip);
  });
  const merged: Span[] = [];
  spans.forEach(sp => {
    const last = merged[merged.length - 1];
    if (last && sp.a - last.b <= opts.holdSec) last.b = Math.max(last.b, sp.b);
    else merged.push({ ...sp });
  });
  return merged;
}

/**
 * The music's gain envelope: 1 between lines, [duckGain] under talking,
 * with ramps. Empty when nothing is said (native then plays it flat).
 */
export function duckEnvelope(
  timeline: Pick<Timeline, 'clips' | 'keepOriginalAudio'>,
  signals: readonly ClipSignals[],
  opts: DuckOptions = DEFAULT_DUCK,
): EnvelopePoint[] {
  const spans = speechSpans(timeline, signals, {
    ...opts,
    // Ramps that would touch each other stay down instead.
    holdSec: Math.max(opts.holdSec, 2 * opts.rampSec),
  });
  if (spans.length === 0) return [];
  const points: EnvelopePoint[] = [];
  const push = (sec: number, gain: number): void => {
    const last = points[points.length - 1];
    const at = round3(Math.max(0, sec));
    if (last && at <= last.sec) {
      last.gain = Math.min(last.gain, gain);
      return;
    }
    points.push({ sec: at, gain });
  };
  spans.forEach(({ a, b }) => {
    if (a - opts.rampSec > 0) push(a - opts.rampSec, 1);
    else if (points.length === 0) push(0, opts.duckGain);
    push(a, opts.duckGain);
    push(b, opts.duckGain);
    push(b + opts.rampSec, 1);
  });
  return points;
}

/**
 * [timeline] with its music ducked under speech when the user asked for it
 * (`music.duck`); what the player and the exporter get.
 */
export function withDucking(
  timeline: Timeline,
  signals: readonly ClipSignals[],
): Timeline {
  if (!timeline.music.duck || timeline.music.off) return timeline;
  const envelope = duckEnvelope(timeline, signals);
  return envelope.length === 0
    ? timeline
    : { ...timeline, music: { ...timeline.music, envelope } };
}

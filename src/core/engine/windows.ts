import type { WindowFeatures } from '../types/engine';
import type { ClipSignals } from '../types/signals';
import { max, mean, median, topHalfMean } from './stats';

export const WINDOW_SEC = 3;
export const STRIDE_SEC = 1;

/**
 * Window start times (§9.1): every `stride` seconds while a full window
 * fits, plus one final window ending exactly at the clip end so the last
 * seconds aren't missed. Clips shorter than one window get a single window.
 */
export function windowStarts(
  durationSec: number,
  windowSec = WINDOW_SEC,
  strideSec = STRIDE_SEC,
): number[] {
  if (durationSec <= 0) return [];
  if (durationSec <= windowSec) return [0];
  const starts: number[] = [];
  const lastStart = durationSec - windowSec;
  for (let s = 0; s <= lastStart + 1e-9; s += strideSec) starts.push(s);
  const tail = starts[starts.length - 1];
  if (lastStart - tail > 1e-6) starts.push(lastStart);
  return starts;
}

/** Values whose timestamp lies in [start, end). */
function inRange(
  times: readonly number[],
  values: readonly number[],
  start: number,
  end: number,
): number[] {
  const out: number[] = [];
  const n = Math.min(times.length, values.length);
  for (let i = 0; i < n; i++) {
    if (times[i] >= start && times[i] < end) out.push(values[i]);
  }
  return out;
}

/** Splits one clip's signals into aggregated windows (§9.1). */
export function buildWindows(
  s: ClipSignals,
  windowSec = WINDOW_SEC,
  strideSec = STRIDE_SEC,
): WindowFeatures[] {
  return windowStarts(s.durationSec, windowSec, strideSec).map(start => {
    const end = Math.min(start + windowSec, s.durationSec);
    // The last window also includes samples stamped exactly at the clip end.
    const until = end >= s.durationSec ? end + 1e-6 : end;
    const frame = (values: readonly number[]): number[] =>
      inRange(s.frameTimes, values, start, until);
    const face = (values: readonly number[]): number[] =>
      inRange(s.faceTimes, values, start, until);
    const audio = (values: readonly number[]): number[] =>
      s.hasAudio ? inRange(s.audioTimes, values, start, until) : [];

    return {
      uri: s.uri,
      startSec: start,
      endSec: end,
      motion: topHalfMean(frame(s.motion)),
      rms: max(audio(s.rms)),
      peak: max(audio(s.peak)),
      faceCount: max(face(s.faceCount)),
      faceArea: max(face(s.faceArea)),
      smile: max(face(s.smile)),
      blur: median(frame(s.blur)),
      brightness: mean(frame(s.brightness)),
      clipped: mean(frame(s.clipped)),
      sceneCuts: s.sceneCuts.filter(t => t > start && t < end),
    };
  });
}

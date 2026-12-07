import type { ClipSignals } from '../types/signals';

/** Audio window the scoring rules were tuned on (§9.1), seconds. */
export const SCORING_AUDIO_WINDOW_SEC = 0.5;

/**
 * [s] with its audio windows merged to about [windowSec] (RMS of the
 * RMS values, max of the peaks), so scoring sees the windows it was tuned
 * on while pause cuts use the fine ones. Unchanged when already that coarse.
 */
export function coarseAudio(
  s: ClipSignals,
  windowSec = SCORING_AUDIO_WINDOW_SEC,
): ClipSignals {
  const t = s.audioTimes;
  if (t.length < 2) return s;
  const step = t[1] - t[0];
  const n = Math.round(windowSec / step);
  if (n <= 1) return s;
  const audioTimes: number[] = [];
  const rms: number[] = [];
  const peak: number[] = [];
  for (let i = 0; i < t.length; i += n) {
    const end = Math.min(t.length, i + n);
    let sq = 0;
    let p = 0;
    for (let j = i; j < end; j++) {
      sq += (s.rms[j] ?? 0) ** 2;
      p = Math.max(p, s.peak[j] ?? 0);
    }
    audioTimes.push(t[i]);
    rms.push(Math.sqrt(sq / (end - i)));
    peak.push(p);
  }
  return { ...s, audioTimes, rms, peak };
}

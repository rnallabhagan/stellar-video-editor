import { editSecOf } from 'stellar-core/engine/edit';
import type { TimelineClip } from 'stellar-core/types/timeline';

/** One frame of the edit (the player and export draw 30 a second). */
export const FRAME_SEC = 1 / 30;

/** The player's time, as the design writes it: 5.62 → "0:05.6", 75.25 → "1:15.3". */
export function clockText(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const tenths = Math.round(safe * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

/**
 * Where each clip starts in the edit, and where the edit ends:
 * [0, cut 1, cut 2, …, end].
 */
export function cutTimes(clips: readonly TimelineClip[]): number[] {
  const times = [0];
  for (const clip of clips) {
    times.push(times[times.length - 1] + editSecOf(clip));
  }
  return times;
}

/** Cuts closer than this to the playhead count as where it already is. */
const SAME_SEC = 0.02;

/**
 * The next cut after [sec] (↓), or the one before it (↑); the start and
 * the end count as cuts. Stays put when there is none further.
 */
export function cutFrom(
  cuts: readonly number[],
  sec: number,
  direction: 1 | -1,
): number {
  if (direction > 0) {
    return cuts.find(c => c > sec + SAME_SEC) ?? cuts[cuts.length - 1] ?? 0;
  }
  for (let i = cuts.length - 1; i >= 0; i--) {
    if (cuts[i] < sec - SAME_SEC) return cuts[i];
  }
  return 0;
}

/** The clip playing at edit second [sec] (the last one at the very end). */
export function clipIndexAt(cuts: readonly number[], sec: number): number {
  for (let i = 1; i < cuts.length; i++) {
    if (sec < cuts[i]) return i - 1;
  }
  return Math.max(0, cuts.length - 2);
}

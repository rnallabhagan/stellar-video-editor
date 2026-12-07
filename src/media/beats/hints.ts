import type { BeatGridResult } from './beatTrack';

/** Beat times a host already knows for a song (from its own catalogue). */
export type BeatHints = {
  /** Every beat, seconds from the start of the audio, ascending. */
  beats: readonly number[];
  /** Beats that start a bar. Default: every 4th beat from the first. */
  downbeats?: readonly number[];
  bpm?: number;
};

/** Fewer beats than this can't carry an edit. */
const MIN_BEATS = 8;
/** A downbeat this close to a beat counts as that beat, seconds. */
const SNAP_SEC = 0.03;

/**
 * Checks the host's beat times and makes a grid of them: why they can't
 * be used, or the grid. Beats past the end of the song are dropped.
 */
export function gridFromHints(
  hints: BeatHints,
  durationSec: number,
): { grid: BeatGridResult } | { problem: string } {
  if (!Array.isArray(hints.beats)) return { problem: 'beats is not a list' };
  const given: readonly unknown[] = hints.beats;
  for (let i = 0; i < given.length; i++) {
    const t = given[i];
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
      return { problem: `beat ${i} is not a time in seconds` };
    }
    const before = given[i - 1];
    if (typeof before === 'number' && t <= before) {
      return { problem: `beats are not in ascending order at ${i}` };
    }
  }
  const beats = hints.beats.filter(t => t <= durationSec + SNAP_SEC);
  if (beats.length < MIN_BEATS) {
    return { problem: `only ${beats.length} beats; ${MIN_BEATS} are needed` };
  }

  let downbeats: number[];
  if (hints.downbeats === undefined) {
    downbeats = beats.filter((_, i) => i % 4 === 0);
  } else if (!Array.isArray(hints.downbeats)) {
    return { problem: 'downbeats is not a list' };
  } else {
    // Each downbeat is one of the beats: snap to the nearest.
    downbeats = [];
    let j = 0;
    for (const d of hints.downbeats) {
      if (typeof d !== 'number' || !Number.isFinite(d)) {
        return { problem: 'a downbeat is not a time in seconds' };
      }
      while (j < beats.length - 1 && beats[j + 1] <= d + SNAP_SEC) j++;
      if (Math.abs(beats[j] - d) <= SNAP_SEC && downbeats.at(-1) !== beats[j]) {
        downbeats.push(beats[j]);
      }
    }
    if (downbeats.length === 0) {
      return { problem: 'no downbeat is on a beat' };
    }
  }

  const bpm =
    typeof hints.bpm === 'number' && hints.bpm > 0 && Number.isFinite(hints.bpm)
      ? hints.bpm
      : Math.round((60 / medianGap(beats)) * 10) / 10;
  return {
    grid: {
      bpm,
      beats,
      downbeats,
      durationSec,
      confidence: 1,
      loudness: [],
    },
  };
}

function medianGap(beats: readonly number[]): number {
  const gaps = beats
    .slice(1)
    .map((t, i) => t - beats[i])
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

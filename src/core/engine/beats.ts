import type { Pick } from '../types/engine';
import type { Track } from '../types/music';

/** The key instant sits this far into each clip. */
export const PEAK_POSITION = 0.35;
/**
 * Odd beat counts pay this many beats of extra "distance", so an even count
 * one beat away always wins a tie (multiples of 2 — cuts on
 * half-bars sound on-rhythm).
 */
const EVEN_PREFERENCE_BEATS = 1;
/** Clips grow this many beats at a time to reach the target (keeps evens). */
const GROW_STEP_BEATS = 2;
/** A clip never grows beyond this multiple of the preset's clip length. */
const MAX_GROWTH = 2;

/** Where the music starts for a track: its start point, or its first downbeat. */
export function musicStartOf(track: Track): number {
  return track.startSec ?? track.downbeats[0] ?? track.beats[0] ?? 0;
}

/** How much of a song an automatic start point looks ahead at, seconds. */
export const AUTO_START_WINDOW_SEC = 30;

/**
 * Where an edit sounds best in a song: the start of its loudest stretch
 * of [windowSec], on a downbeat (or a whole second when the beats aren't
 * sure). A stretch must fit before the song ends. Near ties (within 3 %)
 * go to the earlier start. Without loudness, the first downbeat.
 */
export function autoMusicStart(
  track: {
    beats: readonly number[];
    downbeats: readonly number[];
    durationSec: number;
    loudness?: readonly number[];
  },
  onBeats: boolean,
  windowSec: number = AUTO_START_WINDOW_SEC,
): number {
  const first = track.downbeats[0] ?? track.beats[0] ?? 0;
  const loudness = track.loudness ?? [];
  if (loudness.length === 0) return onBeats ? first : 0;
  // Running sums: each stretch's loudness in constant time.
  const prefix = [0];
  for (const v of loudness) prefix.push(prefix[prefix.length - 1] + v);
  const meanFrom = (sec: number): number => {
    const from = Math.min(loudness.length, Math.floor(sec));
    const to = Math.min(loudness.length, from + Math.round(windowSec));
    return to > from ? (prefix[to] - prefix[from]) / (to - from) : 0;
  };
  const lastStart = Math.max(0, track.durationSec - windowSec);
  const starts = onBeats
    ? track.downbeats.filter(d => d <= lastStart + 1e-6)
    : Array.from({ length: Math.floor(lastStart) + 1 }, (_, i) => i);
  if (starts.length === 0) return onBeats ? first : 0;
  let best = starts[0];
  let bestMean = meanFrom(best);
  for (const start of starts) {
    const mean = meanFrom(start);
    if (mean > bestMean * 1.03) {
      best = start;
      bestMean = mean;
    }
  }
  return best;
}

/** One pick placed on the beat grid. Times: source (in/out), edit (start). */
export type PlacedClip = {
  pick: Pick;
  inSec: number;
  outSec: number;
  /** Where the clip starts in the finished edit, seconds. */
  editStartSec: number;
  beatCount: number;
};

export type BeatPlan = {
  clips: PlacedClip[];
  /** Music position (seconds into the track) where the edit starts. */
  musicStartSec: number;
  durationSec: number;
};

/**
 * How many beats a clip should last, starting at beat [from]: the count whose
 * length is closest to [avgSec], preferring even counts, never longer than
 * the source video ([maxSec]). Always at least 1.
 */
export function chooseBeatCount(
  beats: readonly number[],
  from: number,
  avgSec: number,
  maxSec: number,
): number {
  let best = 1;
  let bestCost = Infinity;
  for (let k = 1; from + k < beats.length; k++) {
    const length = beats[from + k] - beats[from];
    if (length > maxSec && k > 1) break;
    const beatSec = length / k;
    const oddPenalty = k % 2 === 1 ? EVEN_PREFERENCE_BEATS * beatSec : 0;
    const cost = Math.abs(length - avgSec) + oddPenalty;
    if (cost < bestCost) {
      bestCost = cost;
      best = k;
    }
    if (length > avgSec * 2) break;
  }
  return best;
}

/**
 * Lays the picks back to back on the track's beat grid.
 * - starts the music on its first downbeat,
 * - gives each pick a whole number of beats near [avgClipSec],
 * - ends the edit on the downbeat nearest [targetSec]: clips grow 2 beats at
 *   a time to reach it; extra clips/beats at the tail are trimmed; if the
 *   footage can't stretch far enough, it ends on an earlier downbeat,
 * - places each pick's peak ~35 % into its clip, inside the source video.
 */
export function placeOnBeats(
  picks: readonly Pick[],
  track: Track,
  avgClipSec: number,
  targetSec: number,
): BeatPlan {
  const musicStartSec = musicStartOf(track);
  const beats = track.beats.filter(b => b >= musicStartSec - 1e-6);
  const downbeatIdx = downbeatIndices(beats, track.downbeats);
  if (picks.length === 0 || beats.length < 2) {
    return { clips: [], musicStartSec, durationSec: 0 };
  }

  // 1. Ideal beat count for each pick, back to back.
  const counts: number[] = [];
  let cursor = 0;
  for (const pick of picks) {
    if (cursor >= beats.length - 1) break;
    const k = chooseBeatCount(
      beats,
      cursor,
      avgClipSec,
      pick.sourceDurationSec,
    );
    counts.push(k);
    cursor += k;
  }

  // 2. End on the downbeat closest to the target. Grow clips (2 beats at a
  //    time) to reach it; if footage can't stretch that far, end on the last
  //    downbeat we can reach. Then trim/drop any overshoot at the tail.
  const beatSec = (beats[beats.length - 1] - beats[0]) / (beats.length - 1);
  let endBeat = nearestDownbeat(beats, downbeatIdx, targetSec);
  const total = growToward(counts, endBeat, picks, beatSec, avgClipSec);
  if (total < endBeat) endBeat = lastDownbeatAtOrBefore(downbeatIdx, total);
  keepEveryClip(counts, endBeat);
  fitCounts(counts, endBeat);

  // 3. In/out points around each peak.
  const clips: PlacedClip[] = [];
  let at = 0;
  counts.forEach((k, i) => {
    const pick = picks[i];
    const length = beats[at + k] - beats[at];
    const inSec = clampIn(
      pick.peakSec - PEAK_POSITION * length,
      length,
      pick.sourceDurationSec,
    );
    clips.push({
      pick,
      inSec,
      outSec: inSec + length,
      editStartSec: beats[at] - beats[0],
      beatCount: k,
    });
    at += k;
  });
  separateSameSource(clips);
  return { clips, musicStartSec, durationSec: beats[at] - beats[0] };
}

/**
 * Picks of one video can sit a few seconds apart, so their clips
 * could overlap once laid around their peaks. Pushes each later clip past
 * the one before it, then (where the video's end stopped that) pulls earlier
 * ones back. Mutates [clips]; a video too short for all of them keeps the
 * least overlap it can.
 */
function separateSameSource(clips: PlacedClip[]): void {
  const byUri = new Map<string, PlacedClip[]>();
  clips.forEach(c =>
    byUri.set(c.pick.uri, [...(byUri.get(c.pick.uri) ?? []), c]),
  );
  byUri.forEach(group => {
    if (group.length < 2) return;
    const sorted = [...group].sort((a, b) => a.inSec - b.inSec);
    const move = (c: PlacedClip, inSec: number): void => {
      const length = c.outSec - c.inSec;
      c.inSec = clampIn(inSec, length, c.pick.sourceDurationSec);
      c.outSec = c.inSec + length;
    };
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].inSec < sorted[i - 1].outSec) {
        move(sorted[i], sorted[i - 1].outSec);
      }
    }
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i].outSec > sorted[i + 1].inSec) {
        move(
          sorted[i],
          sorted[i + 1].inSec - (sorted[i].outSec - sorted[i].inSec),
        );
      }
    }
  });
}

/** Indices into [beats] that are downbeats (excluding the very first). */
function downbeatIndices(
  beats: readonly number[],
  downbeats: readonly number[],
): number[] {
  const set = downbeats.map(d => beats.findIndex(b => Math.abs(b - d) < 1e-3));
  return set.filter(i => i > 0).sort((a, b) => a - b);
}

/** Downbeat index whose time is closest to [targetSec] into the edit. */
function nearestDownbeat(
  beats: readonly number[],
  downbeatIdx: readonly number[],
  targetSec: number,
): number {
  if (downbeatIdx.length === 0) return beats.length - 1;
  return downbeatIdx.reduce((best, i) =>
    Math.abs(beats[i] - beats[0] - targetSec) <
    Math.abs(beats[best] - beats[0] - targetSec)
      ? i
      : best,
  );
}

/** Last downbeat index ≤ [total]; [total] itself if there is none. */
function lastDownbeatAtOrBefore(
  downbeatIdx: readonly number[],
  total: number,
): number {
  const before = downbeatIdx.filter(i => i <= total);
  return before.length > 0 ? before[before.length - 1] : total;
}

/**
 * Lengthens clips by 2 beats each, round-robin in edit order, until the beat
 * total reaches [endBeat] or no clip can grow (each stays inside its source
 * and ≤ 2 × [avgClipSec]). Mutates [counts]; returns the new total.
 */
function growToward(
  counts: number[],
  endBeat: number,
  picks: readonly Pick[],
  beatSec: number,
  avgClipSec: number,
): number {
  let total = counts.reduce((a, b) => a + b, 0);
  let grew = true;
  while (total < endBeat && grew) {
    grew = false;
    for (let i = 0; i < counts.length && total < endBeat; i++) {
      const step = Math.min(GROW_STEP_BEATS, endBeat - total);
      const lengthSec = (counts[i] + step) * beatSec;
      const fits =
        lengthSec <= picks[i].sourceDurationSec &&
        lengthSec <= avgClipSec * MAX_GROWTH;
      if (fits) {
        counts[i] += step;
        total += step;
        grew = true;
      }
    }
  }
  return total;
}

/**
 * Before the tail is trimmed: while trimming would drop the last clip
 * whole, the longest clip (the latest of equals) gives up a beat, so every
 * pick stays in (QA 2026-12-03). Only when all are one beat do clips drop.
 */
function keepEveryClip(counts: number[], endBeat: number): void {
  let total = counts.reduce((a, b) => a + b, 0);
  while (counts.length > 0 && total - endBeat >= counts[counts.length - 1]) {
    const longest = counts.lastIndexOf(Math.max(...counts));
    if (counts[longest] <= 1) return;
    counts[longest] -= 1;
    total -= 1;
  }
}

/** Trims or drops clips at the tail (in place) so they sum to [endBeat]. */
function fitCounts(counts: number[], endBeat: number): void {
  let total = 0;
  for (let i = 0; i < counts.length; i++) {
    if (total + counts[i] >= endBeat) {
      counts[i] = endBeat - total;
      counts.length = counts[i] > 0 ? i + 1 : i;
      return;
    }
    total += counts[i];
  }
}

/** Start time that puts the clip fully inside the source video. */
function clampIn(inSec: number, length: number, sourceSec: number): number {
  return Math.min(Math.max(inSec, 0), Math.max(0, sourceSec - length));
}

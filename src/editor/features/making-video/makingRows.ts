import { PRESETS } from 'stellar-core/engine/presets';
import { scoreClip } from 'stellar-core/engine/score';
import type { MakingState } from 'stellar-core/services/making';
import type { PresetId, Timeline } from 'stellar-core/types/timeline';
import { pickedMask } from 'stellar-core/utils/analyzingProgress';
import { poolFlags, poolScores } from 'stellar-core/utils/scoreBars';

/** Bars per clip row (design 03). */
export const ROW_BARS = 28;

/**
 * A row's state (design 03 `.done` · `.now` · `.pending`, plus clips that
 * couldn't be read and were left out).
 */
export type RowState = 'done' | 'now' | 'pending' | 'skipped';

export type MakingRow = {
  uri: string;
  state: RowState;
  /** Moment scores 0–1, pooled to at most ROW_BARS bars (done rows). */
  bars: number[];
  /** Per bar: part of a moment picked for the edit. */
  picked: boolean[];
  /** Moments picked from this clip (done rows). */
  picks: number | null;
};

/**
 * One row per chosen clip for "Best parts found": finished clips show their
 * scores with the picked parts marked (the edit is re-cut after each clip,
 * so picks can move as more clips are read); the clip being read and the
 * ones waiting show where they are.
 */
export function makingRows(
  making: Pick<MakingState, 'uris' | 'read' | 'doneCount' | 'status'>,
  timeline: Timeline | null,
  preset: PresetId,
): MakingRow[] {
  const reading = making.status === 'reading';
  return making.uris.map((uri, i) => {
    const signals = making.read[i];
    if (signals) {
      const windows = scoreClip(signals, PRESETS[preset]);
      const clips = (timeline?.clips ?? []).filter(c => c.uri === uri);
      return {
        uri,
        state: 'done',
        bars: poolScores(
          windows.map(w => w.score),
          ROW_BARS,
        ),
        picked: poolFlags(pickedMask(windows, clips), ROW_BARS),
        picks: clips.length,
      };
    }
    const state: RowState =
      i < making.doneCount
        ? 'skipped'
        : i === making.doneCount && reading
        ? 'now'
        : 'pending';
    return { uri, state, bars: [], picked: [], picks: null };
  });
}

/** "Beach run.mp4" → "Beach run". */
export function clipTitle(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

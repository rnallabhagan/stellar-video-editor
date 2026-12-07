/** Splits n items into [bars] consecutive groups: [from, to) index pairs. */
function groups(n: number, bars: number): [number, number][] {
  return Array.from({ length: bars }, (_, b) => {
    const from = Math.floor((b * n) / bars);
    const to = Math.floor(((b + 1) * n) / bars);
    return [from, Math.max(to, from + 1)];
  });
}

/**
 * Shrinks a clip's window scores to at most [maxBars] bars for the
 * "Moment score" card (§3.2), keeping each group's best score so peaks
 * never disappear.
 */
export function poolScores(
  scores: readonly number[],
  maxBars: number,
): number[] {
  if (scores.length <= maxBars) return [...scores];
  return groups(scores.length, maxBars).map(([from, to]) =>
    Math.max(...scores.slice(from, to)),
  );
}

/** Same grouping as poolScores; a bar is highlighted if any of its windows is. */
export function poolFlags(
  flags: readonly boolean[],
  maxBars: number,
): boolean[] {
  if (flags.length <= maxBars) return [...flags];
  return groups(flags.length, maxBars).map(([from, to]) =>
    flags.slice(from, to).some(Boolean),
  );
}

/** A stretch of bars that are all picked or all not: [from, to). */
export type BarRun = { picked: boolean; from: number; to: number };

/**
 * Splits bars into runs of picked / not picked, so each picked run can be
 * boxed as one moment (§3.2 Analyzing).
 */
export function pickedRuns(flags: readonly boolean[]): BarRun[] {
  const runs: BarRun[] = [];
  flags.forEach((picked, i) => {
    const last = runs[runs.length - 1];
    if (last && last.picked === picked) last.to = i + 1;
    else runs.push({ picked, from: i, to: i + 1 });
  });
  return runs;
}

type Span = { startSec: number; endSec: number };

/**
 * Row of each text on the timeline's text lane: texts that overlap in time
 * go on separate rows (first row with room), at most [maxRows]; past that
 * they share the last row.
 */
export function textLanes(texts: readonly Span[], maxRows = 3): number[] {
  const order = texts
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.startSec - b.t.startSec || a.i - b.i);
  const rowEnds: number[] = [];
  const rows = new Array<number>(texts.length).fill(0);
  for (const { t, i } of order) {
    let row = rowEnds.findIndex(end => end <= t.startSec + 1e-6);
    if (row === -1) {
      row = Math.min(rowEnds.length, maxRows - 1);
      if (row === rowEnds.length) rowEnds.push(t.endSec);
    }
    rowEnds[row] = Math.max(rowEnds[row] ?? 0, t.endSec);
    rows[i] = row;
  }
  return rows;
}

/** Rows the lane needs for [rows]. */
export const laneCount = (rows: readonly number[]): number =>
  rows.length === 0 ? 0 : Math.max(...rows) + 1;

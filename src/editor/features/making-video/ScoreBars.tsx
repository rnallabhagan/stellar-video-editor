import type { ReactElement } from 'react';
import { pickedRuns } from 'stellar-core/utils/scoreBars';
import styles from './MakingVideoScreen.module.css';

/** A zero score still shows a stub. */
const MIN_BAR = 0.12;

/**
 * One clip's moment scores as bars, one grid column each; each run of
 * picked bars is rose with a box drawn over it as one best part (the
 * phone's ScoreBars). Decorative: the row's label says how many parts.
 */
export function ScoreBars({
  bars,
  picked,
}: {
  bars: readonly number[];
  picked: readonly boolean[];
}): ReactElement {
  const runs = pickedRuns(picked.slice(0, bars.length)).filter(r => r.picked);
  return (
    <span
      className={styles.bars}
      style={{
        gridTemplateColumns: `repeat(${Math.max(
          1,
          bars.length,
        )}, minmax(3px, 14px))`,
      }}
      aria-hidden="true"
    >
      {bars.map((score, i) => (
        <span
          key={i}
          className={picked[i] ? styles.barPicked : styles.bar}
          style={{
            gridColumn: i + 1,
            height: `${Math.max(MIN_BAR, Math.min(1, score)) * 100}%`,
          }}
        />
      ))}
      {runs.map(run => (
        <span
          key={run.from}
          className={styles.run}
          style={{ gridColumn: `${run.from + 1} / ${run.to + 1}` }}
        />
      ))}
    </span>
  );
}

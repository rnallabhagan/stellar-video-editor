import type { ReactElement } from 'react';
import type { PartSource } from 'stellar-core/editing/bestParts';
import { formatDuration } from 'stellar-core/utils/format';
import { strings } from '../../i18n/en';
import { clockText } from '../edit-video/editTime';
import styles from './BestPartsScreen.module.css';

const t = strings.edit.parts;

/** Stills along each video's filmstrip (design: 12). */
export const PART_FRAMES = 12;

/**
 * One video (web design 08, `HighlightStrip`): its name, length and how
 * many parts are kept, then its whole length as a filmstrip with a box per
 * part — rose with its number in the edit, green edge when you changed
 * it, dashed white when found but left out, a white ring when selected.
 */
export function PartCard({
  source,
  name,
  stills,
  selected,
  onSelect,
}: {
  source: PartSource;
  name: string;
  /** PART_FRAMES stills across the video (undefined while decoding). */
  stills: readonly (string | null | undefined)[];
  selected: string;
  onSelect: (id: string) => void;
}): ReactElement {
  const found = source.kept.length + source.spares.length;
  const d = source.durationSec;
  const pct = (sec: number): string =>
    `${d > 0 ? Math.min(100, Math.max(0, (sec / d) * 100)) : 0}%`;
  const open =
    source.kept.some(k => k.clip.id === selected) ||
    source.spares.some(s => s.id === selected);

  return (
    <section
      className={styles.card}
      data-open={open || undefined}
      aria-label={`${name} · ${formatDuration(d)}`}
    >
      <header className={styles.cardHead}>
        <span
          className={styles.thumb}
          style={
            stills[0] ? { backgroundImage: `url("${stills[0]}")` } : undefined
          }
          aria-hidden="true"
        />
        <h2 className={styles.cardName}>
          {name}
          <span className={styles.mono}> · {formatDuration(d)}</span>
        </h2>
        <span className={styles.keptCount}>
          {t.kept(source.kept.length, found)}
        </span>
      </header>
      <div className={styles.strip}>
        <div className={styles.frames} aria-hidden="true">
          {stills.map((src, i) => (
            <span
              key={i}
              style={src ? { backgroundImage: `url("${src}")` } : undefined}
            />
          ))}
        </div>
        {source.spares.map(s => (
          <button
            key={s.id}
            type="button"
            className={styles.box}
            data-spare=""
            data-selected={s.id === selected || undefined}
            style={{ left: pct(s.inSec), width: pct(s.outSec - s.inSec) }}
            aria-label={t.boxLabel(
              null,
              clockText(s.inSec),
              clockText(s.outSec),
              false,
            )}
            aria-pressed={s.id === selected}
            tabIndex={s.id === selected ? 0 : -1}
            onClick={() => onSelect(s.id)}
          />
        ))}
        {source.kept.map(({ clip, index }) => (
          <button
            key={clip.id}
            type="button"
            className={styles.box}
            data-yours={clip.origin === 'user' || undefined}
            data-selected={clip.id === selected || undefined}
            style={{
              left: pct(clip.inSec),
              width: pct(clip.outSec - clip.inSec),
            }}
            aria-label={t.boxLabel(
              index + 1,
              clockText(clip.inSec),
              clockText(clip.outSec),
              clip.origin === 'user',
            )}
            aria-pressed={clip.id === selected}
            tabIndex={clip.id === selected ? 0 : -1}
            onClick={() => onSelect(clip.id)}
          >
            <span className={styles.badge}>{index + 1}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

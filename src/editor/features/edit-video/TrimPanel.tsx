import type { ReactElement } from 'react';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import styles from './TrimPanel.module.css';

const t = strings.edit.trim;

/** What Find best part said. */
export type BestAnswer =
  | { kind: 'found'; inSec: number; outSec: number; why: string }
  | { kind: 'none' }
  | { kind: 'noSignals' };

/**
 * The inspector while trimming (design 05, state 4): how to trim, then
 * Cancel and Done — the only filled button while trimming. Find best part
 * lives on the strip, by the readout. Done keeps the whole draft as one Undo step.
 */
export function TrimPanel({
  title,
  onBeat,
  answer,
  onUseBest,
  onKeepMine,
  onCancel,
  onDone,
}: {
  title: string;
  onBeat: boolean;
  /** What Find best part (by the readout) found, or null. */
  answer: BestAnswer | null;
  /** Use it: the part moves there (still a draft until Done). */
  onUseBest: () => void;
  onKeepMine: () => void;
  onCancel: () => void;
  /** Keeps every change made in Trim as one Undo step. */
  onDone: () => void;
}): ReactElement {
  return (
    <section className={styles.panel} aria-label={title}>
      <header className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.subtitle}>{t.subtitle}</p>
      </header>
      <div className={styles.scroll}>
        <p className={styles.block}>
          {t.howTo.before} <kbd>←</kbd> <kbd>→</kbd>
          {t.howTo.after(onBeat)}
        </p>
        {answer ? (
          <div className={styles.suggestion} role="status">
            <Icon name="pulse" size={16} className={styles.suggestionIcon} />
            {answer.kind === 'found' ? (
              <>
                <p className={styles.suggestionText}>
                  <b>
                    {t.found(answer.inSec.toFixed(1), answer.outSec.toFixed(1))}
                  </b>
                  <span>{answer.why}</span>
                </p>
                <span className={styles.suggestionButtons}>
                  <Button onClick={onKeepMine}>{t.keepMine}</Button>
                  <Button variant="primary" onClick={onUseBest}>
                    {t.useIt}
                  </Button>
                </span>
              </>
            ) : (
              <p className={styles.suggestionText}>
                <span>{answer.kind === 'none' ? t.noBest : t.noSignals}</span>
              </p>
            )}
          </div>
        ) : null}
      </div>
      <footer className={styles.foot}>
        <Button onClick={onCancel} aria-keyshortcuts="Escape">
          {t.cancel}
        </Button>
        <Button variant="primary" onClick={onDone}>
          {t.done}
        </Button>
      </footer>
    </section>
  );
}

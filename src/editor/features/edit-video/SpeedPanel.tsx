import { useId, type ReactElement } from 'react';
import { ONE_SPEEDS, speedText } from 'stellar-core/editing/speedCurve';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Segmented } from '../../ui/Segmented';
import { Switch } from '../../ui/Switch';
import styles from './SpeedPanel.module.css';

const t = strings.edit.speed;

/**
 * The inspector while Speed is open (web design 06, `SpeedInspector`):
 * One speed or Ramp, the selected point and Remove, what the clip plays in
 * now, Snap ramps to beats (add-on only), the keys, then Cancel and Apply
 * speed — the only filled button while Speed is open.
 */
export function SpeedPanel({
  clipNumber,
  name,
  spanSec,
  mode,
  one,
  point,
  playsText,
  stretched,
  snap,
  onMode,
  onOne,
  onRemove,
  onSnap,
  onCancel,
  onApply,
}: {
  clipNumber: number;
  name: string;
  /** Seconds of video the clip uses now. */
  spanSec: number;
  mode: 'one' | 'ramp';
  one: number;
  /** The selected point: its number, speed and time, and if it's an end. */
  point: { number: number; speed: number; sec: number; end: boolean } | null;
  playsText: string;
  /** The clip's range changes to end on a beat. */
  stretched: boolean;
  /** The snap switch (add-on, ramps on the beat), or null when not shown. */
  snap: boolean | null;
  onMode: (mode: 'one' | 'ramp') => void;
  onOne: (speed: number) => void;
  onRemove: () => void;
  onSnap: (on: boolean) => void;
  onCancel: () => void;
  onApply: () => void;
}): ReactElement {
  const ids = useId();
  return (
    <section className={styles.panel} aria-labelledby={`${ids}-title`}>
      <header className={styles.head}>
        <h2 id={`${ids}-title`} className={styles.title}>
          {t.title(clipNumber)}
        </h2>
        <p className={styles.subtitle}>
          {t.subtitle(name, spanSec.toFixed(1))}
        </p>
      </header>
      <div className={styles.scroll}>
        <div className={styles.block}>
          <Segmented
            label={t.kind}
            className={styles.modes}
            options={[
              { value: 'one', label: t.oneSpeed },
              { value: 'ramp', label: t.ramp },
            ]}
            value={mode}
            onChange={onMode}
          />
        </div>

        {mode === 'one' ? (
          <div className={styles.block}>
            <h3 className={styles.section}>{t.speeds}</h3>
            <div
              className={styles.speeds}
              role="radiogroup"
              aria-label={t.speeds}
            >
              {ONE_SPEEDS.map(s => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={Math.abs(one - s) < 1e-6}
                  className={styles.speed}
                  onClick={() => onOne(s)}
                >
                  {`${s}×`}
                </button>
              ))}
            </div>
          </div>
        ) : point ? (
          <div className={styles.block}>
            <h3 className={styles.section}>{t.selectedPoint}</h3>
            <div className={styles.point}>
              <div role="status">
                <p className={styles.pointName}>{t.point(point.number)}</p>
                <p className={styles.mono}>
                  {t.pointAt(speedText(point.speed), point.sec.toFixed(1))}
                </p>
              </div>
              <button
                type="button"
                className={styles.remove}
                disabled={point.end}
                title={point.end ? t.endPoint : undefined}
                aria-label={
                  point.end ? t.endPoint : t.removeLabel(point.number)
                }
                aria-keyshortcuts="Backspace"
                onClick={onRemove}
              >
                <Icon name="trash" size={18} />
                {t.remove}
                <kbd aria-hidden="true">⌫</kbd>
              </button>
            </div>
          </div>
        ) : null}

        <div className={styles.block}>
          <h3 className={styles.section}>{t.result}</h3>
          <p className={styles.plays}>
            <Icon name="clock" size={18} className={styles.brass} />
            {playsText}
          </p>
          {stretched ? <p className={styles.note}>{t.stretches}</p> : null}
          {snap !== null ? (
            <div className={styles.snap}>
              <span className={styles.snapIcon} aria-hidden="true">
                <Icon name="magnet" size={16} />
              </span>
              <div className={styles.snapText}>
                <p id={`${ids}-snap`}>{t.snap}</p>
                <p id={`${ids}-snapHint`} className={styles.note}>
                  {t.snapHint}
                </p>
              </div>
              <Switch
                checked={snap}
                onChange={onSnap}
                labelledBy={`${ids}-snap`}
                describedBy={`${ids}-snapHint`}
              />
            </div>
          ) : null}
        </div>

        {mode === 'ramp' ? (
          <div className={styles.block}>
            <h3 className={styles.section}>{t.keys}</h3>
            <dl className={styles.keys}>
              <dt>
                <kbd>⌫</kbd>
              </dt>
              <dd>{t.keyRows.remove}</dd>
              <dt>
                <kbd>↑</kbd>
                <kbd>↓</kbd>
              </dt>
              <dd>{t.keyRows.speed}</dd>
              <dt>
                <kbd>←</kbd>
                <kbd>→</kbd>
              </dt>
              <dd>{t.keyRows.select}</dd>
            </dl>
            <p className={styles.note}>
              {t.keyRows.drag} · {t.keyRows.add}
            </p>
          </div>
        ) : null}
      </div>
      <footer className={styles.foot}>
        <Button onClick={onCancel} aria-keyshortcuts="Escape">
          {t.cancel}
        </Button>
        <Button variant="primary" onClick={onApply}>
          {t.apply}
        </Button>
      </footer>
    </section>
  );
}

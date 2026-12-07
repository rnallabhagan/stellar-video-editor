import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import {
  BUILT_TRANSITIONS,
  TRANSITION_LENGTHS,
  isInstant,
} from 'stellar-core/engine/edit';
import type { TransitionType } from 'stellar-core/types/timeline';
import type { PreviewFrames } from 'stellar-media-web';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Switch } from '../../ui/Switch';
import { TransitionCanvas } from './TransitionCanvas';
import styles from './TransitionPanel.module.css';

const t = strings.edit.transition;

/**
 * The inspector for a cut (web design 07, `TransitionInspector`): the nine
 * transitions as tiles of the real two clips (each plays its loop on hover
 * or focus), the length in beats (½ / 1 / 2 / 4; Instant for Cut and Match
 * cut), and the add-on's Centre on the beat. ‹ › walk the cuts. A choice
 * applies at once, one Undo step.
 */
export function TransitionPanel({
  from,
  type,
  beats,
  durationText,
  beatSec,
  frames,
  fallback,
  canPrev,
  canNext,
  busy,
  centred,
  onPrev,
  onNext,
  onType,
  onBeats,
  onCentred,
  onApplyAll,
  onCancel,
  onDone,
}: {
  /** Clip A's number (the cut is into the next one). */
  from: number;
  type: TransitionType;
  beats: number;
  /** "1 beat · 0.51 s" as laid on the edit. */
  durationText: string;
  /** One beat in seconds (each tile's loop length). */
  beatSec: number;
  frames: PreviewFrames | null;
  fallback: string | null;
  canPrev: boolean;
  canNext: boolean;
  /** Finding a match cut's frame. */
  busy: boolean;
  /** Centre on the beat (add-on only), or null where it isn't offered. */
  centred: boolean | null;
  onPrev: () => void;
  onNext: () => void;
  onType: (type: TransitionType) => void;
  onBeats: (beats: number) => void;
  onCentred: (on: boolean) => void;
  /** This cut's transition on every cut (one Undo step). */
  onApplyAll: () => void;
  /** The clip's tab: Cancel drops the draft, Done keeps it (one Undo step). */
  onCancel?: () => void;
  onDone?: () => void;
}): ReactElement {
  const ids = useId();
  const [live, setLive] = useState<TransitionType | null>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const instant = isInstant(type);

  const onTileKey = (event: KeyboardEvent, i: number): void => {
    const cols = 3;
    const step =
      event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowLeft'
        ? -1
        : event.key === 'ArrowDown'
        ? cols
        : event.key === 'ArrowUp'
        ? -cols
        : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = Math.min(BUILT_TRANSITIONS.length - 1, Math.max(0, i + step));
    tiles.current[next]?.focus();
  };

  return (
    <section className={styles.panel} aria-labelledby={`${ids}-title`}>
      <header className={styles.head}>
        <div>
          <h2 id={`${ids}-title`} className={styles.title}>
            {t.title}
          </h2>
          <p className={styles.subtitle}>{t.cut(from, from + 1)}</p>
        </div>
        <div className={styles.walk}>
          <button
            type="button"
            className={styles.round}
            aria-label={t.previous}
            title={`${t.previous} (↑)`}
            aria-keyshortcuts="ArrowUp"
            disabled={!canPrev}
            onClick={onPrev}
          >
            <Icon name="chevron" size={20} className={styles.left} />
          </button>
          <button
            type="button"
            className={styles.round}
            aria-label={t.next}
            title={`${t.next} (↓)`}
            aria-keyshortcuts="ArrowDown"
            disabled={!canNext}
            onClick={onNext}
          >
            <Icon name="chevron" size={20} />
          </button>
        </div>
      </header>

      <div className={styles.scroll}>
        <div
          className={styles.tiles}
          role="radiogroup"
          aria-label={t.options}
          aria-busy={busy}
        >
          {BUILT_TRANSITIONS.map((option, i) => {
            const name = t.names[option];
            const tileBeats = isInstant(option) ? 0 : beats || 1;
            return (
              <button
                key={option}
                ref={el => {
                  tiles.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={option === type}
                tabIndex={option === type ? 0 : -1}
                className={styles.tile}
                onClick={() => onType(option)}
                onKeyDown={e => onTileKey(e, i)}
                onPointerEnter={() => setLive(option)}
                onPointerLeave={() => setLive(l => (l === option ? null : l))}
                onFocus={() => setLive(option)}
                onBlur={() => setLive(l => (l === option ? null : l))}
              >
                <TransitionCanvas
                  className={styles.still}
                  frames={frames}
                  type={option}
                  durationSec={tileBeats * beatSec}
                  playing={live === option}
                  fallback={fallback}
                />
                <span className={styles.name}>{name}</span>
              </button>
            );
          })}
        </div>
        {busy ? (
          <p className={styles.note} role="status">
            {t.matching}
          </p>
        ) : null}

        <div className={styles.block}>
          <div className={styles.lengthHead}>
            <span id={`${ids}-length`}>{t.length}</span>
            <span className={styles.value}>
              {instant ? t.instant : durationText}
            </span>
          </div>
          <LengthStops
            labelledBy={`${ids}-length`}
            beats={beats || 1}
            disabled={instant}
            onBeats={onBeats}
          />
          {centred !== null && !instant ? (
            <div className={styles.centre}>
              <span className={styles.centreIcon} aria-hidden="true">
                <Icon name="magnet" size={16} />
              </span>
              <div className={styles.centreText}>
                <p id={`${ids}-centre`}>{t.centre}</p>
                <p id={`${ids}-centreHint`} className={styles.hint}>
                  {t.centreHint}
                </p>
              </div>
              <Switch
                checked={centred}
                onChange={onCentred}
                labelledBy={`${ids}-centre`}
                describedBy={`${ids}-centreHint`}
              />
            </div>
          ) : null}
        </div>
        <div className={styles.block}>
          <button
            type="button"
            className={styles.applyAll}
            disabled={busy}
            onClick={onApplyAll}
          >
            <Icon name="copy" size={16} />
            {t.applyAll}
          </button>
        </div>
        <p className={styles.note}>{t.keys}</p>
      </div>
      {onCancel && onDone ? (
        <footer className={styles.foot}>
          <Button onClick={onCancel} aria-keyshortcuts="Escape">
            {t.cancel}
          </Button>
          <Button variant="primary" onClick={onDone}>
            {t.done}
          </Button>
        </footer>
      ) : null}
    </section>
  );
}

/**
 * The length slider (design: brass to the chosen stop, ½ 1 2 4 beats): a
 * slider of four stops; drag or click, ← → step.
 */
function LengthStops({
  beats,
  disabled,
  labelledBy,
  onBeats,
}: {
  beats: number;
  disabled: boolean;
  labelledBy: string;
  onBeats: (beats: number) => void;
}): ReactElement {
  const track = useRef<HTMLDivElement>(null);
  const found = TRANSITION_LENGTHS.indexOf(beats);
  const index = found < 0 ? 1 : found;
  const last = TRANSITION_LENGTHS.length - 1;
  const at = (i: number): string => `${(i / last) * 100}%`;
  const stopAt = (clientX: number): number => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return index;
    return Math.round(
      Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * last,
    );
  };
  const pick = (i: number): void => {
    if (i !== index) onBeats(TRANSITION_LENGTHS[i]);
  };
  const onPointer = (event: PointerEvent<HTMLDivElement>): void => {
    if (disabled || (event.type === 'pointermove' && event.buttons === 0)) {
      return;
    }
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    pick(stopAt(event.clientX));
  };
  return (
    <div className={styles.stops} data-disabled={disabled || undefined}>
      <div
        ref={track}
        className={styles.track}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelledBy}
        aria-disabled={disabled || undefined}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={t.lengthValue(TRANSITION_LENGTHS[index])}
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        onKeyDown={event => {
          if (disabled) return;
          const step =
            event.key === 'ArrowRight' || event.key === 'ArrowUp'
              ? 1
              : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
              ? -1
              : 0;
          if (step === 0) return;
          event.preventDefault();
          pick(Math.min(last, Math.max(0, index + step)));
        }}
      >
        <span className={styles.rail} />
        <span className={styles.fill} style={{ width: at(index) }} />
        {TRANSITION_LENGTHS.map((_, i) => (
          <span key={i} className={styles.tick} style={{ left: at(i) }} />
        ))}
        <span className={styles.thumb} style={{ left: at(index) }} />
      </div>
      <div className={styles.labels} aria-hidden="true">
        {t.stops.map((label, i) => (
          <span
            key={label}
            style={{ left: at(i) }}
            data-end={i === last || undefined}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

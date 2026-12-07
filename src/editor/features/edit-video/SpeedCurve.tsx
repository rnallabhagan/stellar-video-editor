import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { deepActiveElement } from '../../platform/activeElement';
import { MAX_SPEED, MIN_SPEED, moveRampPoint } from 'stellar-core/engine/speed';
import {
  curveSamples,
  levelOf,
  speedAtLevel,
  speedText,
} from 'stellar-core/editing/speedCurve';
import type { RampPoint } from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import styles from './SpeedCurve.module.css';

const t = strings.edit.speed;

/** Stills along the clip's footage. */
export const SPEED_STILLS = 12;
/** Room around the curve, px (the ends sit inside the box). */
const PAD_X = 36;
const PAD_TOP = 18;
const PAD_BOTTOM = 22;
/** A press moving less than this is a click. */
const DRAG_PX = 3;

export type RampShape = { id: string; label: string };

type Drag = {
  index: number;
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  from: readonly RampPoint[];
  now: RampPoint[];
};

/**
 * The speed curve: the clip's own frames,
 * its speed on a log scale from 0.1× to 4× (1× labelled), the edit's beats
 * as brass dashes, and the points. Drag a point (ends only up and down),
 * click the curve to add one. Dark in both themes, like the viewer.
 */
export function SpeedCurve({
  clipNumber,
  mode,
  points,
  one,
  selected,
  beats,
  stills,
  shapes,
  shape,
  pointSec,
  onShape,
  onSelect,
  onChange,
  onAdd,
}: {
  clipNumber: number;
  mode: 'one' | 'ramp';
  points: readonly RampPoint[];
  /** The one speed (One speed mode). */
  one: number;
  selected: number;
  /** Beats of the edit along the footage (0–1). */
  beats: readonly number[];
  stills: readonly (string | null | undefined)[];
  /** Ramp shapes (the add-on's), or null in the store edition. */
  shapes: readonly RampShape[] | null;
  shape: string;
  /** Seconds into the clip on the edit where point [t] plays. */
  pointSec: (u: number) => number;
  onShape: (id: string) => void;
  onSelect: (index: number) => void;
  /** New points while dragging ([done] false) and once when let go. */
  onChange: (points: RampPoint[], done: boolean) => void;
  onAdd: (u: number) => void;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const handles = useRef<(HTMLDivElement | null)[]>([]);
  const [size, setSize] = useState({ w: 900, h: 240 });
  const [drag, setDrag] = useState<Drag | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() =>
      setSize({ w: el.clientWidth, h: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Keys move the selection: the focus follows it when it is in here.
  useEffect(() => {
    if (box.current?.contains(deepActiveElement())) {
      handles.current[selected]?.focus();
    }
  }, [selected]);

  const ramp = mode === 'ramp';
  const shown: readonly RampPoint[] = ramp
    ? points
    : [
        { t: 0, speed: one },
        { t: 1, speed: one },
      ];
  const w = Math.max(1, size.w - 2 * PAD_X);
  const h = Math.max(1, size.h - PAD_TOP - PAD_BOTTOM);
  const xOf = (u: number): number => PAD_X + u * w;
  const yOf = (speed: number): number => PAD_TOP + (1 - levelOf(speed)) * h;
  const local = (event: { clientX: number; clientY: number }) => {
    const r = box.current?.getBoundingClientRect();
    return {
      x: event.clientX - (r?.left ?? 0),
      y: event.clientY - (r?.top ?? 0),
    };
  };
  const uAt = (x: number): number => Math.min(1, Math.max(0, (x - PAD_X) / w));
  const speedAtY = (y: number): number => speedAtLevel(1 - (y - PAD_TOP) / h);

  const line = curveSamples(shown)
    .map(
      ([u, s], i) =>
        `${i === 0 ? 'M' : 'L'}${xOf(u).toFixed(1)} ${yOf(s).toFixed(1)}`,
    )
    .join(' ');

  const onPointDown = (
    event: PointerEvent<HTMLDivElement>,
    index: number,
  ): void => {
    if (event.button !== 0 || !ramp) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    onSelect(index);
    setDrag({
      index,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      from: points,
      now: [...points],
    });
  };
  const onPointMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const far = Math.hypot(
      event.clientX - drag.startX,
      event.clientY - drag.startY,
    );
    if (!drag.moved && far < DRAG_PX) return;
    const { x, y } = local(event);
    const now = moveRampPoint(drag.from, drag.index, uAt(x), speedAtY(y));
    setDrag({ ...drag, moved: true, now });
    onChange(now, false);
  };
  const onPointUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    setDrag(null);
    if (drag.moved) onChange(drag.now, true);
  };
  const onBoxDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !ramp) return;
    onAdd(uAt(local(event).x));
  };

  return (
    <section className={styles.panel} aria-label={t.curveTitle}>
      <header className={styles.head}>
        <h2 className={styles.title}>{t.curveTitle}</h2>
        <p className={styles.hint}>{ramp ? t.curveHint : t.curveHintOne}</p>
      </header>
      {shapes && ramp ? (
        <div className={styles.shapes} role="radiogroup" aria-label={t.presets}>
          {[...shapes, { id: 'custom', label: t.custom }].map(s => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={shape === s.id}
              className={styles.shape}
              onClick={() => onShape(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
      <div
        ref={box}
        className={`theme-viewer ${styles.box}`}
        data-speed-curve=""
        data-mode={mode}
        role="group"
        aria-label={t.curveLabel(clipNumber)}
        onPointerDown={onBoxDown}
      >
        <div className={styles.frames} aria-hidden="true">
          {stills.map((src, i) => (
            <span
              key={i}
              style={src ? { backgroundImage: `url("${src}")` } : undefined}
            />
          ))}
        </div>
        <svg
          className={styles.svg}
          width={size.w}
          height={size.h}
          aria-hidden="true"
        >
          {beats.map((u, i) => (
            <line
              key={i}
              className={styles.beat}
              x1={xOf(u)}
              x2={xOf(u)}
              y1={0}
              y2={size.h}
            />
          ))}
          <line
            className={styles.guide}
            x1={PAD_X}
            x2={size.w - PAD_X}
            y1={yOf(MAX_SPEED)}
            y2={yOf(MAX_SPEED)}
          />
          <line
            className={styles.guide}
            x1={PAD_X}
            x2={size.w - PAD_X}
            y1={yOf(1)}
            y2={yOf(1)}
          />
          <path className={styles.curve} d={line} />
        </svg>
        <span
          className={styles.label}
          style={{ top: yOf(MAX_SPEED) }}
          aria-hidden="true"
        >
          {speedText(MAX_SPEED)}
        </span>
        <span
          className={styles.label}
          style={{ top: yOf(1) }}
          aria-hidden="true"
        >
          {speedText(1)}
        </span>
        {shown.map((p, i) => (
          <div
            key={i}
            ref={el => {
              handles.current[i] = el;
            }}
            className={styles.point}
            data-selected={ramp && i === selected ? 'true' : undefined}
            style={{ left: xOf(p.t), top: yOf(p.speed) }}
            role={ramp ? 'slider' : undefined}
            tabIndex={ramp ? (i === selected ? 0 : -1) : undefined}
            aria-hidden={ramp ? undefined : true}
            aria-label={ramp ? t.pointLabel(i + 1) : undefined}
            aria-valuemin={MIN_SPEED}
            aria-valuemax={MAX_SPEED}
            aria-valuenow={Math.round(p.speed * 100) / 100}
            aria-valuetext={t.pointText(
              speedText(p.speed),
              pointSec(p.t).toFixed(1),
            )}
            onFocus={() => {
              if (ramp && i !== selected) onSelect(i);
            }}
            onPointerDown={e => onPointDown(e, i)}
            onPointerMove={onPointMove}
            onPointerUp={onPointUp}
            onPointerCancel={() => setDrag(null)}
          />
        ))}
      </div>
    </section>
  );
}

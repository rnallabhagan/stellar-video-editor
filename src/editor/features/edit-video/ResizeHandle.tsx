import {
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { strings } from '../../i18n/en';
import styles from './ResizeHandle.module.css';

/** Arrow keys move the handle this far, px. */
const KEY_STEP = 24;

/**
 * The handle above the timeline (design 05 `ResizeHandle`, 10 tall, 22 to
 * grab): drag it, or focus it and use ↑ ↓, to give the timeline more or
 * less room.
 */
export function ResizeHandle({
  height,
  min,
  max,
  onChange,
}: {
  height: number;
  min: number;
  max: number;
  onChange: (height: number) => void;
}): ReactElement {
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const clamp = (h: number): number =>
    Math.round(Math.min(max, Math.max(min, h)));

  const onDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startHeight: height };
  };
  const onMove = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (d) onChange(clamp(d.startHeight - (event.clientY - d.startY)));
  };
  const onUp = (): void => {
    drag.current = null;
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const moves: Record<string, number> = {
      ArrowUp: height + KEY_STEP,
      ArrowDown: height - KEY_STEP,
      Home: max,
      End: min,
    };
    const to = moves[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onChange(clamp(to));
  };

  return (
    <div
      className={styles.handle}
      role="separator"
      aria-orientation="horizontal"
      aria-label={strings.edit.timeline.resize}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={height}
      tabIndex={0}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={onKey}
    >
      <span className={styles.grip} />
    </div>
  );
}

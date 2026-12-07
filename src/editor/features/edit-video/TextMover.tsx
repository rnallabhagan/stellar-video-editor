import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import type { TextOverlay } from 'stellar-core/types/timeline';
import { textBoxOf } from 'stellar-media-web';
import { strings } from '../../i18n/en';
import styles from './Viewer.module.css';

const t = strings.edit.text;

/**
 * The text being edited, on the paused picture: a dashed box over it that
 * drags it to a new place (its centre, 0–1 of the frame). Arrow keys nudge
 * it 1 % (⇧ 5 %).
 */
export function TextMover({
  text,
  onMove,
}: {
  text: TextOverlay;
  onMove: (x: number, y: number) => void;
}): ReactElement {
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = layer.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() =>
      setSize({ w: el.clientWidth, h: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    from: { x: number; y: number };
  } | null>(null);

  const box = textBoxOf(text, size.w, size.h);
  const pad = 6;

  const onDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      from: { x: text.x, y: text.y },
    };
  };
  const onMovePointer = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId || size.w <= 0) return;
    onMove(
      d.from.x + (event.clientX - d.startX) / size.w,
      d.from.y + (event.clientY - d.startY) / size.h,
    );
  };
  const onUp = (): void => {
    drag.current = null;
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[event.key];
    if (!m) return;
    event.preventDefault();
    onMove(text.x + m[0], text.y + m[1]);
  };

  return (
    <div ref={layer} className={styles.mover}>
      {box ? (
        <div
          role="button"
          tabIndex={0}
          aria-label={t.moveLabel}
          title={t.moveLabel}
          className={styles.moverBox}
          style={{
            left: box.cx - box.w / 2 - pad,
            top: box.cy - box.h / 2 - pad,
            width: box.w + 2 * pad,
            height: box.h + 2 * pad,
          }}
          onPointerDown={onDown}
          onPointerMove={onMovePointer}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onKeyDown={onKey}
        />
      ) : null}
    </div>
  );
}

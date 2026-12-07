import {
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { strings } from '../../i18n/en';
import styles from './Viewer.module.css';

type Focus = { x: number; y: number };
/** Where a focus can go when the source overhangs the frame by [span]
 * (the renderer clamps the same way, framing.ts). */
const clampFocus = (v: number, span: number): number => {
  const lo = 0.5 / (1 + span);
  return Math.min(1 - lo, Math.max(lo, v));
};

/**
 * A Fill clip on the paused picture: drag to choose what stays in the
 * frame (its focus, 0–1 of the upright video). The picture slides with
 * the pointer and the new framing is kept on release (one Undo step);
 * arrow keys nudge it 2 % (⇧ 10 %).
 */
export function FramePan({
  focus: asked,
  sourceRatio,
  frameRatio,
  onFocus,
}: {
  focus: Focus;
  /** The clip's upright width ÷ height. */
  sourceRatio: number;
  /** The edit's width ÷ height. */
  frameRatio: number;
  onFocus: (focus: Focus) => void;
}): ReactElement | null {
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  // How far the source overhangs the frame, as a share of the frame: a
  // wider source pans sideways, a taller one up and down.
  const spanX = Math.max(0, sourceRatio / frameRatio - 1);
  const spanY = Math.max(0, frameRatio / sourceRatio - 1);
  if (spanX < 0.01 && spanY < 0.01) return null;
  const focus = {
    x: clampFocus(asked.x, spanX),
    y: clampFocus(asked.y, spanY),
  };

  /** Focus after the pointer moved [dx] × [dy] px on a [w] × [h] frame. */
  const moved = (dx: number, dy: number, w: number, h: number): Focus => ({
    x: clampFocus(focus.x - dx / (w * (1 + spanX)), spanX),
    y: clampFocus(focus.y - dy / (h * (1 + spanY)), spanY),
  });
  /** Slides the picture (the frame's first child, the player's canvas). */
  const slide = (pan: HTMLElement, dx: number, dy: number): void => {
    const el = pan.parentElement?.firstElementChild;
    if (el instanceof HTMLElement) {
      el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
    }
  };

  const onDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const r = event.currentTarget.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      w: r.width,
      h: r.height,
    };
  };
  const onMove = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    // Slide only as far as the focus can go (the picture never leaves).
    const f = moved(event.clientX - d.x, event.clientY - d.y, d.w, d.h);
    slide(
      event.currentTarget,
      (focus.x - f.x) * d.w * (1 + spanX),
      (focus.y - f.y) * d.h * (1 + spanY),
    );
  };
  const onUp = (event: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    const f = moved(event.clientX - d.x, event.clientY - d.y, d.w, d.h);
    // shortcut: the slid canvas shows black past the old crop until the
    // player redraws with the new focus (~0.2 s); a live crop would need a
    // player redraw per move.
    slide(event.currentTarget, 0, 0);
    if (f.x !== focus.x || f.y !== focus.y) onFocus(f);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[event.key];
    if (!m) return;
    event.preventDefault();
    onFocus({
      x: clampFocus(focus.x + m[0], spanX),
      y: clampFocus(focus.y + m[1], spanY),
    });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={strings.edit.clip.panLabel}
      title={strings.edit.clip.panLabel}
      className={styles.pan}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={onKey}
    />
  );
}

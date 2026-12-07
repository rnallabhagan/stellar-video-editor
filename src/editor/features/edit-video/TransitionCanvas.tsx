import { useEffect, useRef, type ReactElement } from 'react';
import {
  PREVIEW_LOOP_SEC,
  createTransitionPreview,
  previewStillSec,
  type PreviewFrames,
  type TransitionPreview,
} from 'stellar-media-web';
import type { TransitionType } from 'stellar-core/types/timeline';

let shared: TransitionPreview | null | undefined;

/**
 * One WebGL renderer for every transition preview on the page (browsers
 * allow few contexts). Null without WebGL2: previews show clip A's still.
 */
function sharedPreview(): TransitionPreview | null {
  if (shared === undefined) {
    try {
      shared = createTransitionPreview();
    } catch {
      shared = null;
    }
  }
  return shared;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A transition between the real two clips (web design 07): the cut's
 * half-blend when still; the 3 s loop (A's end, the cut, B's start) while
 * [playing] — never with reduced motion.
 */
export function TransitionCanvas({
  frames,
  type,
  durationSec,
  playing,
  fallback,
  className,
}: {
  frames: PreviewFrames | null;
  type: TransitionType;
  durationSec: number;
  playing: boolean;
  /** Shown when the browser can't draw the preview (clip A's last still). */
  fallback?: string | null;
  className?: string;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = sharedPreview();

  useEffect(() => {
    const el = canvas.current;
    if (!el || !frames || !renderer) return;
    const draw = (loopSec: number): void => {
      const ratio = globalThis.devicePixelRatio || 1;
      const w = Math.round(el.clientWidth * ratio);
      const h = Math.round(el.clientHeight * ratio);
      if (w <= 0 || h <= 0) return;
      if (el.width !== w) el.width = w;
      if (el.height !== h) el.height = h;
      renderer.draw(el, frames, type, durationSec, loopSec);
    };
    if (!playing || reducedMotion()) {
      draw(previewStillSec(durationSec));
      const observer =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => draw(previewStillSec(durationSec)));
      observer?.observe(el);
      return () => observer?.disconnect();
    }
    const started = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      draw(
        ((((now - started) / 1000) % PREVIEW_LOOP_SEC) + PREVIEW_LOOP_SEC) %
          PREVIEW_LOOP_SEC,
      );
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [frames, type, durationSec, playing, renderer]);

  if (!renderer) {
    return fallback ? (
      <img className={className} src={fallback} alt="" />
    ) : (
      <span className={className} />
    );
  }
  return <canvas ref={canvas} className={className} aria-hidden="true" />;
}

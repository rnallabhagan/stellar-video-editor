import { useEffect, useRef, type ReactElement } from 'react';
import { getTextStyle } from 'stellar-core/catalog/text/styles';
import type { TextMotion, TextOverlay } from 'stellar-core/types/timeline';
import { drawTexts, editorFontFamilyOf } from 'stellar-media-web';

/** Sample words per layout style, drawn big enough to read on a tile. */
const SAMPLES: Record<string, Partial<TextOverlay>> = {
  circle: {
    text: 'round we go',
    size: 2.4,
    y: 0.56,
    circle: { radius: 0.3, span: 300 },
  },
  stack: { text: 'make it\nbig', size: 2 },
  wave: { text: 'ride it', size: 2.2, wave: { amplitude: 0.4, wavelength: 3 } },
  spiral: {
    text: 'round and round and in',
    size: 2.4,
    spiral: { radius: 0.42 },
  },
  steps: { text: 'up we go', size: 1.8 },
  split: { text: 'go big or home', size: 1.8 },
};
const LOOP_SEC = 2.6;
const SHOW_SEC = 2.3;

/**
 * A Circle or Stack sample on a tile, drawn by the same renderer as the
 * preview and export: still at rest, or with [motion] looping (a still
 * when the viewer asks for reduced motion).
 */
export function LayoutSample({
  styleId,
  motion,
  className,
}: {
  styleId: string;
  motion?: TextMotion;
  className?: string;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const sample: TextOverlay = {
      id: 'sample',
      kind: 'text',
      text: '',
      startSec: 0,
      endSec: motion ? SHOW_SEC : 100,
      x: 0.5,
      y: 0.5,
      styleId,
      animation: motion ?? 'none',
      ...SAMPLES[styleId],
    };
    const still =
      !motion ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let frame = 0;
    let alive = true;
    const begin = performance.now();
    const draw = (): void => {
      const { width, height } = el.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(width * ratio);
      const h = Math.round(height * ratio);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      const sec = still
        ? SHOW_SEC / 2
        : Math.min(
            ((performance.now() - begin) / 1000) % LOOP_SEC,
            SHOW_SEC - 0.01,
          );
      if (w > 0 && h > 0) drawTexts(ctx, [sample], sec, w, h);
      if (!still) frame = requestAnimationFrame(draw);
    };
    const family = editorFontFamilyOf(getTextStyle(styleId));
    void (document.fonts?.load(`24px "${family}"`) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        if (alive) draw();
      });
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [styleId, motion]);

  return <canvas ref={canvas} className={className} aria-hidden="true" />;
}

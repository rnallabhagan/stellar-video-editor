import { useEffect, useRef, type ReactElement } from 'react';
import { textSettledSec } from 'stellar-core/engine/text';
import type { TextOverlay } from 'stellar-core/types/timeline';
import { drawTexts, textFontFamilies } from 'stellar-media-web';
import type { EditPlayer } from './useEditPlayer';
import styles from './Viewer.module.css';

/** Fade out of every text, seconds (core text.ts OUT_SEC). */
const OUT_SEC = 0.3;

/**
 * The edit's texts over the picture (the player draws the clips): one 2D
 * canvas in the frame, redrawn each animation frame at the player's time
 * with the same drawing the export uses (stellar-media-web drawTexts).
 *
 * [heldId]: the text being edited on a paused picture. It never shows its
 * way in or out there (owner's bug: a text at its own start was invisible
 * because its way in starts empty): it holds its settled pose
 * (`textSettledSec`), and a new animation or style plays its way in once,
 * then holds.
 */
export function TextLayer({
  texts,
  player,
  heldId = null,
}: {
  texts: readonly TextOverlay[];
  player: EditPlayer;
  heldId?: string | null;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { now } = player;
  const held = heldId ? texts.find(o => o.id === heldId) ?? null : null;

  // A new look on the held text plays its way in once, from now.
  const look = held ? `${held.id}|${held.styleId}|${held.animation ?? ''}` : '';
  const seen = useRef(look);
  const replayFrom = useRef<number | null>(null);
  const heldIdNow = held?.id;
  useEffect(() => {
    const same =
      heldIdNow !== undefined && seen.current.startsWith(`${heldIdNow}|`);
    replayFrom.current =
      same && look !== seen.current ? performance.now() : null;
    seen.current = look;
  }, [look, heldIdNow]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    let frame = 0;
    let fontsReady = false;
    // The title fonts load on first use; draw once they are in.
    void Promise.all(
      textFontFamilies().map(f =>
        document.fonts?.load(`32px "${f}"`).catch(() => undefined),
      ),
    ).then(() => {
      fontsReady = true;
    });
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
      if (fontsReady && w > 0 && h > 0) {
        const sec = now();
        const showing =
          held !== null && sec >= held.startSec && sec < held.endSec;
        drawTexts(
          ctx,
          showing ? texts.filter(o => o.id !== held.id) : texts,
          sec,
          w,
          h,
        );
        if (showing) drawTexts(ctx, [held], heldSec(held, sec), w, h);
      }
      frame = requestAnimationFrame(draw);
    };
    const heldSec = (o: TextOverlay, sec: number): number => {
      const settled = textSettledSec(o);
      const from = replayFrom.current;
      if (from !== null) {
        const at = o.startSec + (performance.now() - from) / 1000;
        if (at < settled) return at;
        replayFrom.current = null;
      }
      return Math.min(
        Math.max(sec, settled),
        Math.max(settled, o.endSec - OUT_SEC - 0.01),
      );
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [texts, now, held]);

  return <canvas ref={canvas} className={styles.texts} aria-hidden="true" />;
}

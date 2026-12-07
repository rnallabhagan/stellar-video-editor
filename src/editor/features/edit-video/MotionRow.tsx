import {
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type RefObject,
  type ReactElement,
} from 'react';
import { getTextStyle } from 'stellar-core/catalog/text/styles';
import { textMotionsFor } from 'stellar-core/engine/text';
import type { TextMotion, TextOverlay } from 'stellar-core/types/timeline';
import { drawTexts, textFontFamilies } from 'stellar-media-web';
import { strings } from '../../i18n/en';
import { LayoutSample } from './LayoutSample';
import motion from './TextMotions.module.css';

const t = strings.edit.text;

/** Presets that move the text as one block, so they suit every style. */
const BLOCK_MOTIONS: readonly TextMotion[] = [
  'pop',
  'slideUp',
  'zoom',
  'bounce',
  'punch',
];

/** A tile's loop: the text on screen, then a beat of nothing, seconds. */
const SHOWN_SEC = 2.2;
const LOOP_SEC = 2.6;

/** The sample each tile animates (Count up needs digits). */
const sampleFor = (m: TextMotion): TextOverlay => ({
  id: m,
  kind: 'text',
  text: m === 'countUp' ? t.sampleNumber : t.sample,
  startSec: 0,
  endSec: SHOWN_SEC,
  x: 0.5,
  y: 0.5,
  styleId: 'marquee',
  size: 2,
  animation: m,
});

/**
 * Draws every tile with the edit's own text drawing (drawTexts), one
 * animation frame for all; reduced motion shows each one at rest.
 */
function useTilePreviews(
  canvases: RefObject<(HTMLCanvasElement | null)[]>,
  motions: readonly TextMotion[],
): void {
  useEffect(() => {
    const still = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const samples = motions.map(sampleFor);
    let frame = 0;
    let ready = false;
    void Promise.all(
      textFontFamilies().map(f =>
        document.fonts?.load(`32px "${f}"`).catch(() => undefined),
      ),
    ).then(() => {
      ready = true;
    });
    const start = performance.now();
    const draw = (): void => {
      const sec = still ? 1.5 : ((performance.now() - start) / 1000) % LOOP_SEC;
      const ratio = window.devicePixelRatio || 1;
      canvases.current.forEach((el, i) => {
        const ctx = el?.getContext('2d');
        if (!el || !ctx) return;
        const w = Math.round(el.clientWidth * ratio);
        const h = Math.round(el.clientHeight * ratio);
        if (el.width !== w || el.height !== h) {
          el.width = w;
          el.height = h;
        }
        ctx.clearRect(0, 0, w, h);
        if (ready && w > 0) drawTexts(ctx, [samples[i]], sec, w, h);
      });
      if (!still || !ready) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [canvases, motions]);
}

/**
 * Text animations as one scrolling row of even tiles (owner: like a
 * phone's text-animation picker): each a live "Aa" loop with its name
 * under it, the chosen one ringed. Wheel, trackpad or drag scroll it; the
 * edges fade where there's more; ← → move along it (a radio group); the
 * chosen one scrolls into view. Clicking the chosen one again clears it.
 * The animations are the ones text style [styleId] offers; Circle's and
 * Stack's own loop their real drawing.
 */
export function MotionRow({
  labelledBy,
  styleId,
  value,
  onChange,
}: {
  labelledBy: string;
  styleId: string;
  value: TextMotion | undefined;
  onChange: (value: TextMotion | undefined) => void;
}): ReactElement {
  const drawn = getTextStyle(styleId).layout !== undefined;
  // Layout styles: their own, then the presets that move the whole block
  // (textDraw applies those to a layout too; letter ones would sit still).
  const motions = useMemo(
    () =>
      drawn
        ? [...textMotionsFor(styleId), ...BLOCK_MOTIONS]
        : textMotionsFor(styleId),
    [drawn, styleId],
  );
  const row = useRef<HTMLDivElement>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  useTilePreviews(canvases, motions);
  const current = Math.max(0, motions.indexOf(value ?? 'none'));

  // The chosen one in view.
  useEffect(() => {
    tiles.current[current]?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth',
    });
  }, [current]);

  const onKey = (event: KeyboardEvent, i: number): void => {
    const n = motions.length;
    const cols = Math.max(
      1,
      Math.round(
        (row.current?.clientWidth ?? 0) /
          (tiles.current[0]?.getBoundingClientRect().width || 1),
      ),
    );
    const to =
      event.key === 'ArrowDown'
        ? Math.min(n - 1, i + cols)
        : event.key === 'ArrowUp'
        ? Math.max(0, i - cols)
        : event.key === 'ArrowRight'
        ? Math.min(n - 1, i + 1)
        : event.key === 'ArrowLeft'
        ? Math.max(0, i - 1)
        : event.key === 'Home'
        ? 0
        : event.key === 'End'
        ? n - 1
        : -1;
    if (to < 0) return;
    event.preventDefault();
    tiles.current[to]?.focus();
    onChange(motions[to]);
  };

  return (
    <div
      ref={row}
      className={motion.row}
      role="radiogroup"
      aria-labelledby={labelledBy}
    >
      {motions.map((m, i) => (
        <button
          key={m}
          ref={el => {
            tiles.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === m}
          tabIndex={i === current ? 0 : -1}
          className={motion.tile}
          onClick={() => onChange(value === m ? undefined : m)}
          onKeyDown={e => onKey(e, i)}
        >
          <span className={motion.stage} aria-hidden="true">
            {drawn && m !== 'none' ? (
              <LayoutSample
                styleId={styleId}
                motion={m}
                className={motion.canvas}
              />
            ) : (
              <canvas
                ref={el => {
                  canvases.current[i] = el;
                }}
                className={motion.canvas}
              />
            )}
          </span>
          <span className={motion.name}>{t.motions[m]}</span>
        </button>
      ))}
    </div>
  );
}

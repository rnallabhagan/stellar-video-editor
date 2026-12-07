import {
  fontFamilyOf,
  getTextStyle,
  LAYOUT_TEXT_STYLES,
  TEXT_LAYOUT,
  TEXT_STYLES,
  textOnFill,
  type TextStyle,
} from 'stellar-core/catalog/text/styles';
import {
  isLetterMotion,
  letterPoseAt,
  textAlignOf,
  textColorOf,
  textMotionAt,
  textSizeOf,
} from 'stellar-core/engine/text';
import {
  textLayoutAt,
  type TextLayoutFrame,
} from 'stellar-core/engine/textLayout';
import type { TextOverlay } from 'stellar-core/types/timeline';

/*
 * The edit's texts drawn with Canvas 2D, for the web preview (a layer over
 * the player) and the export. Same layout data as the phone
 * (packages/core/assets/text/styles.json): size from the frame's short
 * side, lines broken at a 1080 reference so every output size breaks the
 * same, the block kept inside the frame. Fonts are the app's own files,
 * registered under `fontFamilyOf` names (the app's font stylesheet).
 *
 * Motion comes from core `textMotionAt` (the text's quick preset, else its
 * style's way in), the same for the preview and the export.
 * shortcut: not frame-matched to native; check against the Mac renderer
 * if web exports must match the phone's frame for frame.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines.slice(0, TEXT_LAYOUT.maxLines);
}

/**
 * Text [o]'s lines and block on a [width] × [height] frame: lines broken at
 * the 1080 reference, the block's centre kept inside the frame minus the
 * safe margin. Leaves [ctx] set to the text's font.
 */
function measure(
  ctx: Ctx,
  o: TextOverlay,
  width: number,
  height: number,
): {
  lines: string[];
  lineH: number;
  blockW: number;
  blockH: number;
  cx: number;
  cy: number;
} {
  const L = TEXT_LAYOUT;
  const style = getTextStyle(o.styleId);
  const short = Math.min(width, height);
  const px = style.size * textSizeOf(o) * short;
  const text = style.caps ? o.text.toUpperCase() : o.text;
  ctx.font = `${px}px "${editorFontFamilyOf(style)}"`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${style.tracking * px}px`;
  // Break lines at the 1080 reference, so every size breaks the same.
  const scale = L.referenceUnit / short;
  ctx.font = `${px * scale}px "${editorFontFamilyOf(style)}"`;
  const lines = wrap(ctx, text, L.maxWidth * width * scale);
  ctx.font = `${px}px "${editorFontFamilyOf(style)}"`;
  const lineH = px * style.lineHeight;
  const blockW = Math.max(...lines.map(l => ctx.measureText(l).width));
  const blockH = lineH * lines.length;
  const safeX = L.safe * width;
  const safeY = L.safe * height;
  const cx = Math.min(
    Math.max(o.x * width, safeX + blockW / 2),
    width - safeX - blockW / 2,
  );
  const cy = Math.min(
    Math.max(o.y * height, safeY + blockH / 2),
    height - safeY - blockH / 2,
  );
  return { lines, lineH, blockW, blockH, cx, cy };
}

/**
 * Where text [o] sits on a [width] × [height] frame, fully in (the dashed
 * box that drags it on the paused picture): centre and size, px.
 */
export function textBoxOf(
  o: TextOverlay,
  width: number,
  height: number,
): { cx: number; cy: number; w: number; h: number } | null {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx || width <= 0 || height <= 0) return null;
  const shown = o.text.trim() === '' ? { ...o, text: 'Aa' } : o;
  const layout = layoutOf(
    ctx,
    { ...shown, animation: 'none' },
    0,
    width,
    height,
  );
  if (layout) {
    return {
      cx: layout.cx,
      cy: layout.cy,
      w: layout.frame.widthEm * layout.px,
      h: layout.frame.heightEm * layout.px,
    };
  }
  const m = measure(ctx, shown, width, height);
  return { cx: m.cx, cy: m.cy, w: m.blockW, h: m.blockH };
}

/** Draws the texts showing at edit second [sec] on a [width] × [height] frame. */
export function drawTexts(
  ctx: Ctx,
  overlays: readonly TextOverlay[],
  sec: number,
  width: number,
  height: number,
): void {
  const L = TEXT_LAYOUT;
  const short = Math.min(width, height);
  for (const o of overlays) {
    if (sec < o.startSec || sec >= o.endSec || o.text.trim() === '') continue;
    const style = getTextStyle(o.styleId);
    const pose = textMotionAt(o, sec);
    const { alpha } = pose;
    if (alpha <= 0) continue;
    const px = style.size * textSizeOf(o) * short;
    const align = textAlignOf(o);
    const color = textColorOf(o);

    ctx.save();
    ctx.globalAlpha = alpha;
    const layout = layoutOf(ctx, o, sec, width, height);
    if (layout) {
      drawLayout(ctx, layout, pose, style.shadow, color);
      ctx.restore();
      continue;
    }
    const { lines, lineH, blockW, blockH, cx, cy } = measure(
      ctx,
      o,
      width,
      height,
    );

    // Motion, in em of the font size.
    const dx = pose.dxEm * px;
    const dy = pose.dyEm * px;
    const zoom = pose.scale;

    if (style.background === 'card') {
      ctx.fillStyle = style.fill;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.translate(cx + dx, cy + dy);
    ctx.scale(zoom, zoom);

    const left = -blockW / 2;
    const top = -blockH / 2;
    if (style.background === 'box' || style.background === 'band') {
      const padX = (style.background === 'box' ? L.boxPadX : L.bandPadX) * px;
      const padY = (style.background === 'box' ? L.boxPadY : L.bandPadY) * px;
      ctx.globalAlpha =
        alpha * (style.background === 'band' ? 1 : style.fillAlpha);
      ctx.fillStyle = style.background === 'band' ? color : style.fill;
      const r = style.background === 'box' ? L.boxRadius * px : 0;
      ctx.beginPath();
      ctx.roundRect(
        left - padX,
        top - padY,
        blockW + 2 * padX,
        blockH + 2 * padY,
        r,
      );
      ctx.fill();
      ctx.globalAlpha = alpha;
    }
    if (style.shadow) {
      ctx.shadowColor = `rgba(0,0,0,${L.shadowAlpha})`;
      ctx.shadowBlur = L.shadowBlur * px;
      ctx.shadowOffsetY = L.shadowDy * px;
    }
    ctx.fillStyle = style.background === 'band' ? textOnFill(color) : color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    const x = align === 'left' ? left : align === 'right' ? -left : 0;
    if (isLetterMotion(o)) {
      drawLetters(ctx, o, sec, lines, x, top, lineH, align, alpha);
      ctx.restore();
      continue;
    }
    // Typewriter: the first characters only, laid out as the whole text.
    let chars = Math.round(
      pose.reveal * lines.reduce((n, l) => n + l.length, 0),
    );
    // Where the last shown character ends (typeCursor's cursor goes there).
    let caret: { x: number; y: number } | null = null;
    const k = align === 'left' ? 1 : align === 'center' ? 0.5 : 0;
    lines.forEach((line, i) => {
      const shown = line.slice(0, Math.max(0, chars));
      const y = top + lineH * (i + 0.5);
      const before = chars;
      chars -= line.length;
      const at =
        shown.length < line.length && align !== 'left'
          ? // Keep each letter where the whole line puts it.
            x -
            (align === 'center' ? 0.5 : 1) * ctx.measureText(line).width +
            (align === 'center' ? 0.5 : 1) * ctx.measureText(shown).width
          : x;
      if (caret === null || before > 0) {
        caret = { x: at + k * ctx.measureText(shown).width, y };
      }
      if (shown) ctx.fillText(shown, at, y);
    });
    const em = lineH / style.lineHeight;
    if (pose.cursor && caret) {
      const c: { x: number; y: number } = caret;
      ctx.globalAlpha = alpha * pose.cursor;
      ctx.fillRect(c.x + 0.06 * em, c.y - 0.45 * em, 0.08 * em, 0.9 * em);
    }
    if (pose.underline && pose.underline > 0) {
      // Swept left to right under the whole block.
      ctx.fillRect(
        left,
        top + blockH - lineH / 2 + 0.6 * em,
        blockW * pose.underline,
        0.09 * em,
      );
    }
    ctx.restore();
  }
}

type Layout = { frame: TextLayoutFrame; px: number; cx: number; cy: number };

/**
 * Circle and Stack: core `textLayoutAt` measured with this font, and the
 * anchor in px (a Stack kept inside the frame, a ring's centre where it
 * was put). null for the plain styles. Leaves [ctx] set to the font.
 */
function layoutOf(
  ctx: Ctx,
  o: TextOverlay,
  sec: number,
  width: number,
  height: number,
): Layout | null {
  const style = getTextStyle(o.styleId);
  if (!style.layout) return null;
  const px = style.size * textSizeOf(o) * Math.min(width, height);
  ctx.font = `${px}px "${editorFontFamilyOf(style)}"`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${style.tracking * px}px`;
  const frame = textLayoutAt(
    style.caps ? { ...o, text: o.text.toUpperCase() } : o,
    sec,
    s => ctx.measureText(s).width / px,
  );
  if (!frame) return null;
  let cx = o.x * width;
  let cy = o.y * height;
  // A ring or spiral sits where it was put; the others stay inside the frame.
  if (style.layout !== 'circle' && style.layout !== 'spiral') {
    const half = (n: number, size: number, frameSize: number): number =>
      Math.min(
        Math.max(n, TEXT_LAYOUT.safe * frameSize + size / 2),
        frameSize - TEXT_LAYOUT.safe * frameSize - size / 2,
      );
    // At rest size, so the block doesn't jump while it animates.
    cx = half(cx, frame.widthEm * px, width);
    cy = half(cy, frame.heightEm * px, height);
  }
  return { frame, px, cx, cy };
}

/** Draws a Circle or Stack frame; [ctx] has the text's font and block alpha. */
function drawLayout(
  ctx: Ctx,
  { frame, px, cx, cy }: Layout,
  pose: { dxEm: number; dyEm: number; scale: number },
  shadow: boolean,
  color: string,
): void {
  const L = TEXT_LAYOUT;
  ctx.translate(cx + pose.dxEm * px, cy + pose.dyEm * px);
  ctx.scale(pose.scale, pose.scale);
  if (shadow) {
    ctx.shadowColor = `rgba(0,0,0,${L.shadowAlpha})`;
    ctx.shadowBlur = L.shadowBlur * px;
    ctx.shadowOffsetY = L.shadowDy * px;
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const blockAlpha = ctx.globalAlpha;
  const a = frame.accent;
  if (a && a.alpha > 0 && a.endDeg > a.startDeg) {
    ctx.globalAlpha = blockAlpha * a.alpha;
    ctx.lineWidth = a.widthEm * px;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      a.radiusEm * px,
      (a.startDeg * Math.PI) / 180,
      (a.endDeg * Math.PI) / 180,
    );
    ctx.stroke();
  }
  for (const p of frame.pieces) {
    if (p.alpha <= 0 || p.scale <= 0) continue;
    ctx.save();
    ctx.globalAlpha = blockAlpha * p.alpha;
    ctx.translate(p.xEm * px, p.yEm * px);
    ctx.rotate((p.rotateDeg * Math.PI) / 180);
    ctx.scale(p.scale, p.scale);
    ctx.fillText(p.text, 0, 0);
    ctx.restore();
  }
}

/**
 * The per-letter presets: each letter in its place on its line (as the
 * whole line lays it out), posed by core `letterPoseAt` with plain 2D
 * transforms, so native can draw the same. [ctx] is at the block's centre
 * with the font, colour and shadow set.
 */
function drawLetters(
  ctx: Ctx,
  o: TextOverlay,
  sec: number,
  lines: readonly string[],
  x: number,
  top: number,
  lineH: number,
  align: CanvasTextAlign,
  blockAlpha: number,
): void {
  const count = lines.reduce((n, l) => n + [...l].length, 0);
  // Words for the word presets (a line break ends a word too).
  const words = lines.reduce(
    (n, l) => n + l.split(/\s+/).filter(Boolean).length,
    0,
  );
  let word = -1;
  const em = lineH / getTextStyle(o.styleId).lineHeight;
  ctx.textAlign = 'center';
  let index = 0;
  lines.forEach((line, i) => {
    const width = ctx.measureText(line).width;
    const left =
      align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
    const y = top + lineH * (i + 0.5);
    let before = '';
    let gap = true;
    for (const ch of line) {
      const blank = ch.trim() === '';
      if (!blank && gap) word += 1;
      gap = blank;
      const at = left + ctx.measureText(before).width;
      const w = ctx.measureText(ch).width;
      before += ch;
      const p = letterPoseAt(o, sec, index, count, {
        index: Math.max(0, word),
        count: words,
      });
      index += 1;
      if (p.alpha <= 0 || blank) continue;
      ctx.save();
      if (p.clipLine) {
        // Rises from behind its line: only the line's box shows.
        ctx.beginPath();
        ctx.rect(at - em, y - lineH / 2, w + 2 * em, lineH);
        ctx.clip();
      }
      ctx.globalAlpha = blockAlpha * p.alpha;
      if (p.blurEm > 0.005 && 'filter' in ctx) {
        ctx.filter = `blur(${(p.blurEm * em).toFixed(2)}px)`;
      }
      ctx.translate(at + w / 2 + p.dxEm * em, y + p.dyEm * em);
      // Turn about the origin (e.g. the top edge for Swing).
      ctx.translate(0, p.originYEm * em);
      ctx.rotate((p.rotateDeg * Math.PI) / 180);
      ctx.scale(p.scaleX, p.scaleY);
      ctx.translate(0, -p.originYEm * em);
      const digit = p.digitShift && /[0-9]/.test(ch);
      ctx.fillText(
        digit ? String((Number(ch) + (p.digitShift ?? 0)) % 10) : ch,
        0,
        0,
      );
      ctx.restore();
    }
  });
}

/**
 * The family a title style's font is registered under in the page: its
 * file name with a prefix, so a host page's own font of the same name is
 * never used by mistake.
 */
export function editorFontFamilyOf(style: TextStyle): string {
  return `Stellar ${fontFamilyOf(style)}`;
}

/** The font families the texts use (load them before drawing). */
export function textFontFamilies(): string[] {
  return [
    ...new Set([...TEXT_STYLES, ...LAYOUT_TEXT_STYLES].map(editorFontFamilyOf)),
  ];
}

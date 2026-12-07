import { getTextStyle } from '../catalog/text/styles';
import type { CircleText, TextMotion, TextOverlay } from '../types/timeline';
import {
  CIRCLE_MOTIONS,
  LAYOUT_MOTIONS,
  STACK_MOTIONS,
  staggerSec,
  textSizeOf,
} from './text';

/**
 * Circle and Stack text styles (owner, 2026-12-02): where each piece of a
 * text goes at a moment, for every renderer (web canvas, Android, iOS).
 * Pure; the renderer measures its own font and draws what comes back.
 *
 * Units: 1 em = the text's font size = style size × text size × the
 * frame's short side. Positions are the centre of each piece's em box
 * (canvas `textBaseline = 'middle'`), relative to the text's anchor:
 * Circle = the ring's centre at (x, y) of the frame, Stack = the block's
 * centre (kept inside the frame by the renderer, like other text).
 * Angles are degrees clockwise with y pointing down (canvas / Android).
 * The text's block pose (`textMotionAt`: fade in and out) applies on top.
 */

/** Advance width of [text] at a font size of 1, in em (the renderer's own font). */
export type MeasureEm = (text: string) => number;

/** One letter (Circle) or word (Stack), posed. */
export type PiecePose = {
  text: string;
  xEm: number;
  yEm: number;
  /** About the piece's centre, clockwise. */
  rotateDeg: number;
  /** Times the text's font size. */
  scale: number;
  alpha: number;
};

/** Circle's thin arc in the text colour, about the anchor. */
export type AccentArc = {
  radiusEm: number;
  /** Drawn clockwise from start to end (start < end). */
  startDeg: number;
  endDeg: number;
  /** Stroke width, round caps. */
  widthEm: number;
  alpha: number;
};

export type TextLayoutFrame = {
  pieces: PiecePose[];
  accent: AccentArc | null;
  /** Size at rest, for the drag box and keeping a Stack inside the frame. */
  widthEm: number;
  heightEm: number;
};

export const CIRCLE_DEFAULTS: Required<Omit<CircleText, 'bigWord'>> = {
  radius: 0.28,
  span: 270,
  bottom: false,
  accent: true,
};
export const MIN_CIRCLE_RADIUS = 0.12;
export const MAX_CIRCLE_RADIUS = 0.45;
export const MIN_CIRCLE_SPAN = 90;
/** The big word, times the font size. */
export const BIG_WORD_SCALE = 1.7;
/** Spin: degrees a second, clockwise. */
export const SPIN_DEG_PER_SEC = 20;
/** Stack lines fill this width at auto size, em; sizes stay within the bounds below. */
export const STACK_WIDTH_EM = 4.4;
export const MIN_STACK_SIZE = 0.6;
export const MAX_STACK_SIZE = 2.4;

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));
const easeOut = (p: number): number => 1 - (1 - p) ** 3;
const easeOutExpo = (p: number): number => (p >= 1 ? 1 : 1 - 2 ** (-10 * p));
const easeOutBack = (p: number): number => {
  const c = 1.7;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};
const DEG = 180 / Math.PI;
/** Middle of the em box above the baseline, em (baseline sits on the ring). */
const MID_ABOVE_BASELINE = 0.35;
/** Cap height, em, for the accent inside bottom text. */
const CAP_EM = 0.72;

const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** Circle settings of [o] with the defaults filled in, clamped. */
export function circleOf(o: TextOverlay): Required<CircleText> {
  const c = o.circle ?? {};
  const words = wordsOf(o.text);
  return {
    radius: clamp(
      c.radius ?? CIRCLE_DEFAULTS.radius,
      MIN_CIRCLE_RADIUS,
      MAX_CIRCLE_RADIUS,
    ),
    span: clamp(c.span ?? CIRCLE_DEFAULTS.span, MIN_CIRCLE_SPAN, 360),
    bottom: c.bottom ?? CIRCLE_DEFAULTS.bottom,
    accent: c.accent ?? CIRCLE_DEFAULTS.accent,
    bigWord:
      c.bigWord === undefined || c.bigWord >= words.length
        ? autoBigWord(words)
        : c.bigWord,
  };
}

/** The longest word (the last of equals), or −1 with fewer than two words. */
export function autoBigWord(words: readonly string[]): number {
  if (words.length < 2) return -1;
  let best = 0;
  words.forEach((w, i) => {
    if ([...w].length >= [...words[best]].length) best = i;
  });
  return best;
}

/** Which of the layout's animations runs: the text's, else the first real one. */
function motionOf(o: TextOverlay, offered: readonly TextMotion[]): TextMotion {
  return o.animation !== undefined && offered.includes(o.animation)
    ? o.animation
    : offered[2];
}

/** Where every piece of [o] is at edit second [sec], or null for a plain style. */
export function textLayoutAt(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame | null {
  const layout = getTextStyle(o.styleId).layout;
  switch (layout) {
    case 'circle':
      return circleLayout(o, sec, measure);
    case 'stack':
      return stackLayout(o, sec, measure);
    case 'wave':
      return waveLayout(o, sec, measure);
    case 'spiral':
      return spiralLayout(o, sec, measure);
    case 'steps':
      return stepsLayout(o, sec, measure);
    case 'split':
      return splitLayout(o, sec, measure);
    default:
      return null;
  }
}

/** The letters of [words] along one line: centre of each (em) and the line's length. */
function lineOf(
  words: readonly string[],
  measure: MeasureEm,
): { glyphs: { ch: string; at: number }[]; length: number } {
  const glyphs: { ch: string; at: number }[] = [];
  const gap = measure(' ');
  let pos = 0;
  words.forEach((w, wi) => {
    if (wi > 0) pos += gap;
    for (const ch of w) {
      const adv = measure(ch);
      glyphs.push({ ch, at: pos + adv / 2 });
      pos += adv;
    }
  });
  return { glyphs, length: pos };
}

/** Time into text [o], and its length on screen (both seconds). */
const timeOf = (o: TextOverlay, sec: number): { t: number; life: number } => ({
  t: sec - o.startSec,
  life: Math.max(1e-6, o.endSec - o.startSec),
});

export const WAVE_DEFAULTS = { amplitude: 0.5, wavelength: 6 };
export const WAVE_AMPLITUDE: readonly [number, number] = [0.1, 1.5];
export const WAVE_LENGTH: readonly [number, number] = [2, 12];
/** Ripple: waves a second running through the text. */
export const RIPPLE_HZ = 0.8;

/**
 * Wave: the words on one line along a sine path (`amplitude` up and down,
 * one wave every `wavelength`, both em), centred on the anchor, each
 * letter turned to the path's slope. Ripple: the wave runs through the
 * text (left to right) while it shows. Rise in: letters come up into
 * place one after another.
 */
export function waveLayout(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame {
  const A = clamp(
    o.wave?.amplitude ?? WAVE_DEFAULTS.amplitude,
    ...WAVE_AMPLITUDE,
  );
  const L = clamp(
    o.wave?.wavelength ?? WAVE_DEFAULTS.wavelength,
    ...WAVE_LENGTH,
  );
  const { glyphs, length } = lineOf(wordsOf(o.text), measure);
  const motion = motionOf(o, LAYOUT_MOTIONS.wave);
  const { t, life } = timeOf(o, sec);
  const k = (2 * Math.PI) / L;
  const phase =
    motion === 'ripple' ? -2 * Math.PI * RIPPLE_HZ * Math.max(0, t) : 0;
  const step = staggerSec(o, glyphs.length);
  const inSec = Math.min(0.5, life / 2);
  const pieces = glyphs.map((g, i): PiecePose => {
    const x = g.at - length / 2;
    let y = -A * Math.sin(k * x + phase);
    let alpha = 1;
    if (motion === 'ripple') alpha = clamp(t / 0.4, 0, 1);
    if (motion === 'riseIn') {
      const p = clamp((t - i * step) / inSec, 0, 1);
      y += 1.2 * (1 - easeOutExpo(p));
      alpha = clamp(p * 2.5, 0, 1);
    }
    return {
      text: g.ch,
      xEm: x,
      yEm: y,
      rotateDeg: Math.atan(-A * k * Math.cos(k * x + phase)) * DEG,
      scale: 1,
      alpha,
    };
  });
  return { pieces, accent: null, widthEm: length + 0.5, heightEm: 2 * A + 1.2 };
}

export const SPIRAL_DEFAULTS = { radius: 0.3, turns: 1.5 };
export const SPIRAL_RADIUS: readonly [number, number] = [0.15, 0.45];
export const SPIRAL_TURNS: readonly [number, number] = [1, 3];
/** Where the spiral ends, times its outer radius. */
const SPIRAL_INNER = 0.25;

/**
 * Spiral: the letters from the top of an outer ring (`radius`, 0–1 of
 * the short side, around the anchor) inwards, clockwise, over `turns`
 * turns; the radius and the letters shrink together towards the centre.
 * Text too long for the spiral gets smaller. Unwind: letters appear
 * from the outside in. Spin: the whole spiral turns slowly.
 */
export function spiralLayout(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame {
  const emOfShort = getTextStyle(o.styleId).size * textSizeOf(o);
  const R0 =
    clamp(o.spiral?.radius ?? SPIRAL_DEFAULTS.radius, ...SPIRAL_RADIUS) /
    emOfShort;
  const turns = clamp(
    o.spiral?.turns ?? SPIRAL_DEFAULTS.turns,
    ...SPIRAL_TURNS,
  );
  const end = 2 * Math.PI * turns;
  const rAt = (phi: number): number =>
    R0 * (1 - ((1 - SPIRAL_INNER) * Math.min(phi, end)) / end);
  const words = wordsOf(o.text);
  const gap = measure(' ');
  // Angle travelled at each letter's centre for letters [k] times their size.
  const place = (k: number): { phi: number[]; s: number[]; total: number } => {
    const phi: number[] = [];
    const s: number[] = [];
    let at = 0;
    words.forEach((w, wi) => {
      if (wi > 0) at += (gap * k * (rAt(at) / R0)) / rAt(at);
      for (const ch of w) {
        const size = (k * rAt(at)) / R0;
        const adv = measure(ch) * size;
        const mid = at + adv / 2 / rAt(at);
        phi.push(mid);
        s.push((k * rAt(mid)) / R0);
        at += adv / rAt(at);
      }
    });
    return { phi, s, total: at };
  };
  let k = 1;
  let laid = place(k);
  // Shrink until the text ends inside the spiral.
  for (let i = 0; i < 6 && laid.total > end; i++) {
    k *= Math.max(0.5, end / laid.total) * 0.98;
    laid = place(k);
  }
  const chars = words.flatMap(w => [...w]);
  const n = chars.length;
  const motion = motionOf(o, LAYOUT_MOTIONS.spiral);
  const { t, life } = timeOf(o, sec);
  const spin = motion === 'spin' ? SPIN_DEG_PER_SEC * Math.max(0, t) : 0;
  const drawn =
    motion === 'unwind' ? clamp(t / Math.min(1.4, life / 2), 0, 1) : 1;
  const pieces = chars.map((ch, i): PiecePose => {
    const phi = laid.phi[i];
    const g = laid.s[i];
    const deg = -90 + phi * DEG + spin;
    const r = rAt(phi) + MID_ABOVE_BASELINE * g;
    let alpha = 1;
    let pop = 1;
    if (motion === 'unwind') {
      const p = clamp((drawn * (n + 1.5) - i) / 1.5, 0, 1);
      alpha = p;
      pop = 0.6 + 0.4 * easeOutBack(p);
    } else if (motion === 'spin') {
      alpha = clamp(t / 0.4, 0, 1);
    }
    return {
      text: ch,
      xEm: r * Math.cos(deg / DEG),
      yEm: r * Math.sin(deg / DEG),
      rotateDeg: deg + 90,
      scale: g * pop,
      alpha,
    };
  });
  const size = 2 * (R0 + 0.8 * k);
  return { pieces, accent: null, widthEm: size, heightEm: size };
}

export const STEPS_DEFAULTS = { shift: 0.9 };
export const STEPS_SHIFT: readonly [number, number] = [0.3, 2];
/** Steps: word sizes in turn, big then small. */
const STEP_SIZES = [1.3, 0.85];

/**
 * Steps: one word a line, each `shift` em right of the one above, sizes
 * big and small in turn, the staircase centred on the anchor. Step in:
 * word by word from the left. Drop: each word falls into place with a
 * small bounce, one after another.
 */
export function stepsLayout(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame {
  const style = getTextStyle(o.styleId);
  const shift = clamp(o.steps?.shift ?? STEPS_DEFAULTS.shift, ...STEPS_SHIFT);
  const words = wordsOf(o.text);
  const sizes = words.map((_, i) => STEP_SIZES[i % 2]);
  const widths = words.map((w, i) => measure(w) * sizes[i]);
  const W = Math.max(0, ...widths.map((w, i) => i * shift + w));
  const ys = rows(sizes.map(s => s * style.lineHeight));
  const motion = motionOf(o, LAYOUT_MOTIONS.steps);
  const { t, life } = timeOf(o, sec);
  const step = staggerSec(o, words.length, motion === 'drop' ? 0.1 : 0.14);
  const pieces = words.map((w, i): PiecePose => {
    const p = clamp((t - i * step) / Math.min(0.42, life / 2), 0, 1);
    let dx = 0;
    let dy = 0;
    let alpha = 1;
    if (motion === 'stepIn') {
      dx = -0.8 * (1 - easeOutExpo(p));
      alpha = clamp(p * 2, 0, 1);
    } else if (motion === 'drop') {
      dy = -1.6 * (1 - easeOutBack(p));
      alpha = clamp(p * 3, 0, 1);
    }
    return {
      text: w,
      xEm: i * shift + widths[i] / 2 - W / 2 + dx,
      yEm: ys.centres[i] + dy,
      rotateDeg: 0,
      scale: sizes[i],
      alpha,
    };
  });
  return { pieces, accent: null, widthEm: W, heightEm: ys.height };
}

/** Centres of rows [heights] stacked top to bottom, the block centred on 0. */
function rows(heights: readonly number[]): {
  centres: number[];
  height: number;
} {
  const height = heights.reduce((a, b) => a + b, 0);
  let top = -height / 2;
  const centres = heights.map(h => {
    const c = top + h / 2;
    top += h;
    return c;
  });
  return { centres, height };
}

/** Split: the big word, times the others. */
export const SPLIT_BIG_SCALE = 2;

/**
 * Split: one word a row, the words taking turns at the left and right
 * edges of the block (two columns), and one big word (`bigWord`, the
 * longest by default) across the middle at SPLIT_BIG_SCALE. Slide apart:
 * each word starts at the centre and slides out to its side; the big
 * word grows in. Pop words: word by word.
 */
export function splitLayout(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame {
  const style = getTextStyle(o.styleId);
  const words = wordsOf(o.text);
  const set = o.split?.bigWord;
  const big =
    set === undefined || set >= words.length ? autoBigWord(words) : set;
  const sizes = words.map((_, i) => (i === big ? SPLIT_BIG_SCALE : 1));
  const widths = words.map((w, i) => measure(w) * sizes[i]);
  const small = widths.filter((_, i) => i !== big);
  const W = Math.max(big >= 0 ? widths[big] : 0, 1.8 * Math.max(0, ...small));
  const ys = rows(sizes.map(s => s * style.lineHeight));
  const motion = motionOf(o, LAYOUT_MOTIONS.split);
  const { t, life } = timeOf(o, sec);
  const step = staggerSec(o, words.length, motion === 'popWord' ? 0.08 : 0.1);
  let side = 0;
  const pieces = words.map((w, i): PiecePose => {
    const x =
      i === big
        ? 0
        : side++ % 2 === 0
        ? -W / 2 + widths[i] / 2
        : W / 2 - widths[i] / 2;
    const p = clamp((t - i * step) / Math.min(0.4, life / 2), 0, 1);
    let scale = sizes[i];
    let at = x;
    let alpha = 1;
    if (motion === 'slideApart') {
      at = x * easeOutExpo(p);
      if (i === big) scale *= 0.6 + 0.4 * easeOutBack(p);
      alpha = clamp(p * 3, 0, 1);
    } else if (motion === 'popWord') {
      scale *= Math.max(0, easeOutBack(p));
      alpha = clamp(p * 3, 0, 1);
    }
    return { text: w, xEm: at, yEm: ys.centres[i], rotateDeg: 0, scale, alpha };
  });
  return { pieces, accent: null, widthEm: W, heightEm: ys.height };
}

/**
 * Circle: the words one after another along a ring of `radius` around the
 * anchor, centred on its top (or its bottom, reading left to right), each
 * letter upright to the ring with its baseline on it. The big word is
 * BIG_WORD_SCALE times the rest. Text longer than the arc shrinks to fit;
 * a full ring (360°) spreads the letters evenly all round.
 * Animations: Draw on (letters appear along the arc, the accent grows
 * with them), Fly in (each letter travels along the ring into place, one
 * after another), Spin (the whole ring turns slowly).
 */
export function circleLayout(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame {
  const c = circleOf(o);
  const emOfShort = getTextStyle(o.styleId).size * textSizeOf(o);
  const R = c.radius / emOfShort;
  const dir = c.bottom ? -1 : 1;
  const full = c.span >= 360;
  const words = wordsOf(o.text);
  const gap = measure(' ');

  // Each letter's centre along the line, before fitting.
  const glyphs: { ch: string; at: number; s: number }[] = [];
  let pos = 0;
  words.forEach((w, wi) => {
    if (wi > 0) pos += gap;
    const s = wi === c.bigWord ? BIG_WORD_SCALE : 1;
    for (const ch of w) {
      const adv = measure(ch) * s;
      glyphs.push({ ch, at: pos + adv / 2, s });
      pos += adv;
    }
  });
  const n = glyphs.length;
  const maxS = glyphs.some(g => g.s > 1) ? BIG_WORD_SCALE : 1;
  const ringLen = (full ? 2 * Math.PI : c.span / DEG) * R;
  const need = pos + (full ? gap : 0);
  const k = need > 0 ? Math.min(1, ringLen / need) : 1;
  const extra = full && n > 0 ? Math.max(0, ringLen - k * need) / n : 0;
  const length = k * pos + extra * n;

  const motion = motionOf(o, CIRCLE_MOTIONS);
  const life = Math.max(1e-6, o.endSec - o.startSec);
  const t = sec - o.startSec;
  const spin = motion === 'spin' ? SPIN_DEG_PER_SEC * Math.max(0, t) : 0;
  const mid = (dir > 0 ? -90 : 90) + spin;
  const drawSec = Math.min(1.2, life / 2);
  const drawn = motion === 'drawOn' ? clamp(t / drawSec, 0, 1) : 1;
  const flyIn = Math.min(0.7, life / 2);
  const flyStep = staggerSec(o, n, 0.05);

  const pieces = glyphs.map((g, i): PiecePose => {
    const along = k * g.at + extra * (i + 0.5) - length / 2;
    let deg = mid + dir * (along / R) * DEG;
    let alpha = 1;
    let pop = 1;
    if (motion === 'drawOn') {
      const p = clamp((drawn * (n + 1.5) - i) / 1.5, 0, 1);
      alpha = p;
      pop = 0.6 + 0.4 * easeOutBack(p);
    } else if (motion === 'flyPath') {
      const p = clamp((t - i * flyStep) / flyIn, 0, 1);
      deg -= dir * 120 * (1 - easeOutExpo(p));
      alpha = clamp(p * 2.5, 0, 1);
    } else if (motion === 'spin') {
      alpha = clamp(t / 0.4, 0, 1);
    }
    const scale = g.s * k * pop;
    const r = R + dir * MID_ABOVE_BASELINE * g.s * k;
    const rad = deg / DEG;
    return {
      text: g.ch,
      xEm: r * Math.cos(rad),
      yEm: r * Math.sin(rad),
      rotateDeg: deg + dir * 90,
      scale,
      alpha,
    };
  });

  let accent: AccentArc | null = null;
  if (c.accent && n > 0) {
    const range = full ? 360 : (length / R) * DEG;
    const half = 0.35 * range;
    const grow =
      motion === 'drawOn'
        ? easeOut(drawn)
        : motion === 'flyPath'
        ? easeOut(clamp(t / (flyIn + flyStep * n), 0, 1))
        : 1;
    const startDeg = mid - half;
    accent = {
      radiusEm: dir > 0 ? R - 0.35 * k : R - (CAP_EM * maxS + 0.35) * k,
      startDeg,
      endDeg: startDeg + 2 * half * grow,
      widthEm: 0.07,
      alpha: motion === 'spin' ? clamp(t / 0.4, 0, 1) : grow > 0 ? 1 : 0,
    };
  }
  const size = 2 * (R + (1 - MID_ABOVE_BASELINE) * maxS * k);
  return { pieces, accent, widthEm: size, heightEm: size };
}

/**
 * Stack lines of [text]: the typed lines; with none typed, the words one
 * to a line, a short word (≤ 3 letters) sharing a line with its neighbour
 * while the pair stays ≤ 10 letters ("the world / isn't / more").
 */
export function stackLinesOf(text: string): string[] {
  const typed = text
    .split('\n')
    .map(l => l.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  if (typed.length > 1) return typed;
  const lines: string[][] = [];
  for (const w of wordsOf(text)) {
    const line = lines[lines.length - 1];
    const short = (s: string): boolean => [...s].length <= 3;
    if (
      line &&
      line.length === 1 &&
      (short(line[0]) || short(w)) &&
      [...line[0]].length + [...w].length <= 10
    ) {
      line.push(w);
    } else {
      lines.push([w]);
    }
  }
  return lines.map(l => l.join(' '));
}

/**
 * Stack: the text in lines (`stackLinesOf`), each at its own size — auto
 * sizes make every line STACK_WIDTH_EM wide, so short lines come out big —
 * set tight (the style's line height times each line's size, so lines
 * may touch), aligned by the text's alignment. One piece per word.
 * Animations (fixed seconds, never beat-timed): Slam (each line from 1.4×
 * to 1× with a small settle, one after another), Pop (word by word),
 * Slide (lines in from alternate sides).
 */
export function stackLayout(
  o: TextOverlay,
  sec: number,
  measure: MeasureEm,
): TextLayoutFrame {
  const style = getTextStyle(o.styleId);
  const lines = stackLinesOf(o.text);
  const sizes = lines.map((line, i) => {
    const set = o.stack?.sizes?.[i];
    if (set !== undefined && set > 0) {
      return clamp(set, MIN_STACK_SIZE, MAX_STACK_SIZE);
    }
    const w = measure(line);
    return w > 0
      ? clamp(STACK_WIDTH_EM / w, MIN_STACK_SIZE, MAX_STACK_SIZE)
      : 1;
  });
  const widths = lines.map((line, i) => measure(line) * sizes[i]);
  const W = Math.max(0, ...widths);
  const lead = style.lineHeight;
  // Line centres, first at 0, then the block centred.
  const ys: number[] = [];
  let y = 0;
  sizes.forEach((s, i) => {
    if (i > 0) y += (lead * (sizes[i - 1] + s)) / 2;
    ys.push(y);
  });
  const H = lines.length
    ? y + (lead * (sizes[0] + sizes[sizes.length - 1])) / 2
    : 0;
  const top = lines.length ? (lead * sizes[0]) / 2 - H / 2 : 0;
  const align = o.align ?? style.align;

  const motion = motionOf(o, STACK_MOTIONS);
  const life = Math.max(1e-6, o.endSec - o.startSec);
  const t = sec - o.startSec;
  const wordCount = lines.reduce((n, l) => n + wordsOf(l).length, 0);
  // TODO(add-on): line entrances on the music's beats would come through an
  // AdvancedPlugin hook (beat-timed text carries patent risk); the core
  // uses seconds.
  const lineStep = staggerSec(
    o,
    lines.length,
    motion === 'slideAlt' ? 0.12 : 0.16,
  );
  const wordStep = staggerSec(o, wordCount, 0.08);

  const pieces: PiecePose[] = [];
  let wordIndex = 0;
  lines.forEach((line, li) => {
    const s = sizes[li];
    const lw = widths[li];
    let x =
      align === 'left' ? -W / 2 : align === 'right' ? W / 2 - lw : -lw / 2;
    const space = measure(' ') * s;
    const lt = t - li * lineStep;
    for (const word of wordsOf(line)) {
      const ww = measure(word) * s;
      let scale = s;
      let alpha = 1;
      let dx = 0;
      if (motion === 'slam') {
        const p = clamp(lt / Math.min(0.38, life / 2), 0, 1);
        scale *= 1 + 0.4 * (1 - easeOutBack(p));
        alpha = clamp(p * 4, 0, 1);
      } else if (motion === 'popWord') {
        const p = clamp(
          (t - wordIndex * wordStep) / Math.min(0.32, life / 2),
          0,
          1,
        );
        scale *= Math.max(0, easeOutBack(p));
        alpha = clamp(p * 3, 0, 1);
      } else if (motion === 'slideAlt') {
        const p = clamp(lt / Math.min(0.45, life / 2), 0, 1);
        dx = (li % 2 === 0 ? -1 : 1) * (1 - easeOutExpo(p)) * (W + 1);
        alpha = clamp(p * 2, 0, 1);
      }
      pieces.push({
        text: word,
        xEm: x + ww / 2 + dx,
        yEm: top + ys[li],
        rotateDeg: 0,
        scale,
        alpha,
      });
      x += ww + space;
      wordIndex += 1;
    }
  });
  return { pieces, accent: null, widthEm: W, heightEm: H };
}

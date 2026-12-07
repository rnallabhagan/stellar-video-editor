import {
  getTextStyle,
  TEXT_LAYOUT,
  type TextLayoutKind,
  type TextStyle,
} from '../catalog/text/styles';
import type {
  PlainTextMotion,
  TextAlign,
  TextMotion,
  TextOverlay,
  Timeline,
} from '../types/timeline';

/**
 * Text & titles (§14b Phase 12). Pure helpers on the timeline's
 * `overlays`; native draws them (TextOverlays.kt / TextModel.swift).
 * Times are edit times in seconds. Values equal to the style's default are
 * left out of the overlay, like looks (engine/look.ts).
 */

/** Shortest text on screen, seconds. */
export const MIN_TEXT_SEC = 0.5;
/** Length of new text, seconds. */
export const DEFAULT_TEXT_SEC = 3;
export const MAX_TEXTS = 20;
export const MAX_TEXT_CHARS = 120;
/** Typed line breaks kept (native also wraps long lines). */
export const MAX_TEXT_LINES = 4;
export const MIN_TEXT_SIZE = 0.5;
export const MAX_TEXT_SIZE = 2;

export type TextPatch = Partial<
  Pick<
    TextOverlay,
    | 'text'
    | 'x'
    | 'y'
    | 'styleId'
    | 'color'
    | 'size'
    | 'align'
    | 'animation'
    | 'circle'
    | 'stack'
    | 'wave'
    | 'spiral'
    | 'steps'
    | 'split'
  >
>;
export type TimeDrag = 'start' | 'end' | 'move';

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** At most MAX_TEXT_LINES lines and MAX_TEXT_CHARS characters (typing keeps its spaces). */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .slice(0, MAX_TEXT_LINES)
    .join('\n')
    .slice(0, MAX_TEXT_CHARS);
}

/** True when the text would draw nothing (native skips it). */
export const isBlank = (o: TextOverlay): boolean => o.text.trim() === '';

export function textColorOf(o: TextOverlay): string {
  return o.color ?? getTextStyle(o.styleId).color;
}
export function textSizeOf(o: TextOverlay): number {
  return o.size ?? 1;
}
export function textAlignOf(o: TextOverlay): TextAlign {
  return o.align ?? getTextStyle(o.styleId).align;
}

/** Drops fields that equal the style's default. */
function tidy(o: TextOverlay): TextOverlay {
  const style = getTextStyle(o.styleId);
  const next: TextOverlay = { ...o };
  if (next.color === undefined || next.color.toUpperCase() === style.color) {
    delete next.color;
  }
  if (next.size === undefined || Math.abs(next.size - 1) < 0.005) {
    delete next.size;
  }
  if (next.align === undefined || next.align === style.align) {
    delete next.align;
  }
  if (next.animation === undefined) delete next.animation;
  for (const key of [
    'circle',
    'stack',
    'wave',
    'spiral',
    'steps',
    'split',
  ] as const) {
    const v = next[key];
    if (v === undefined || Object.values(v).every(x => x === undefined)) {
      delete next[key];
    }
  }
  return next;
}

/**
 * New text of [style] at [atSec] for [lengthSec] (DEFAULT_TEXT_SEC; shorter
 * at the end of the edit), at the style's usual place. When that would
 * cover another text, it goes right after it (and after the next one…)
 * while it still fits; else at [atSec], on a row of its own. null when
 * the edit already has MAX_TEXTS or is too short.
 */
export function addText(
  overlays: readonly TextOverlay[],
  opts: {
    id: string;
    style: TextStyle;
    text: string;
    atSec: number;
    editSec: number;
    lengthSec?: number;
  },
): TextOverlay[] | null {
  const { id, style, text, atSec, editSec } = opts;
  if (overlays.length >= MAX_TEXTS || editSec < MIN_TEXT_SEC) return null;
  const length = Math.min(
    Math.max(MIN_TEXT_SEC, opts.lengthSec ?? DEFAULT_TEXT_SEC),
    editSec,
  );
  const startSec = freeStart(
    overlays,
    clamp(atSec, 0, editSec - length),
    length,
    editSec,
  );
  const added: TextOverlay = {
    id,
    kind: 'text',
    text: cleanText(text),
    startSec: round3(startSec),
    endSec: round3(startSec + length),
    x: style.x,
    y: style.y,
    styleId: style.id,
  };
  return [...overlays, added];
}

/** The first start from [at] where [length] covers no text, else [at]. */
function freeStart(
  overlays: readonly TextOverlay[],
  at: number,
  length: number,
  editSec: number,
): number {
  let start = at;
  for (;;) {
    const hit = overlays.find(
      o => o.startSec < start + length - 1e-6 && o.endSec > start + 1e-6,
    );
    if (!hit) return start;
    start = hit.endSec;
    if (start + length > editSec + 1e-6) return at;
  }
}

/**
 * [patch] applied to text [id]. A new style takes its own colour and
 * alignment (they are part of its look); size and place stay.
 */
export function updateText(
  overlays: readonly TextOverlay[],
  id: string,
  patch: TextPatch,
): TextOverlay[] {
  return overlays.map(o => {
    if (o.id !== id) return o;
    const next: TextOverlay = { ...o, ...patch };
    if (patch.styleId !== undefined && patch.styleId !== o.styleId) {
      if (patch.color === undefined) delete next.color;
      if (patch.align === undefined) delete next.align;
      // An animation the new style doesn't offer goes back to its own.
      if (
        next.animation !== undefined &&
        !textMotionsFor(next.styleId).includes(next.animation)
      ) {
        delete next.animation;
      }
    }
    if (patch.text !== undefined) next.text = cleanText(patch.text);
    next.x = round3(clamp(next.x, 0, 1));
    next.y = round3(clamp(next.y, 0, 1));
    if (next.size !== undefined) {
      next.size = round2(clamp(next.size, MIN_TEXT_SIZE, MAX_TEXT_SIZE));
    }
    if (next.color !== undefined && !HEX.test(next.color)) delete next.color;
    if (next.color !== undefined) next.color = next.color.toUpperCase();
    return tidy(next);
  });
}

/**
 * Text [id] of [base] with its start, end or whole range moved by
 * [deltaSec] (a drag on the text lane), kept inside the edit and at least
 * MIN_TEXT_SEC long. Steps of 0.1 s, or onto the nearest time of [grid]
 * (the beats, with Cut on the beat on).
 */
export function dragTextTime(
  base: readonly TextOverlay[],
  id: string,
  mode: TimeDrag,
  deltaSec: number,
  editSec: number,
  grid?: readonly number[],
): TextOverlay[] {
  const near = (sec: number): number =>
    grid && grid.length > 0
      ? grid.reduce((b, g) => (Math.abs(g - sec) < Math.abs(b - sec) ? g : b))
      : sec;
  return base.map(o => {
    if (o.id !== id) return o;
    // The moved edge lands on the grid (a move: its start).
    const from = mode === 'end' ? o.endSec : o.startSec;
    const d = grid?.length
      ? near(from + deltaSec) - from
      : Math.round(deltaSec * 10) / 10;
    let { startSec, endSec } = o;
    if (mode === 'move') {
      const length = endSec - startSec;
      startSec = clamp(startSec + d, 0, Math.max(0, editSec - length));
      endSec = Math.min(editSec, startSec + length);
    } else if (mode === 'start') {
      startSec = clamp(startSec + d, 0, endSec - MIN_TEXT_SEC);
    } else {
      endSec = clamp(endSec + d, startSec + MIN_TEXT_SEC, editSec);
    }
    return { ...o, startSec: round3(startSec), endSec: round3(endSec) };
  });
}

/** Sets text [id]'s start or end to [sec] (e.g. the playhead), within the same limits. */
export function setTextEdge(
  overlays: readonly TextOverlay[],
  id: string,
  edge: 'start' | 'end',
  sec: number,
  editSec: number,
): TextOverlay[] {
  const o = overlays.find(x => x.id === id);
  if (!o) return [...overlays];
  const delta = sec - (edge === 'start' ? o.startSec : o.endSec);
  return dragTextTime(overlays, id, edge, delta, editSec);
}

export function removeText(
  overlays: readonly TextOverlay[],
  id: string,
): TextOverlay[] {
  return overlays.filter(o => o.id !== id);
}

/**
 * After the edit changed length (trim, remove, length, style, music):
 * every text stays, kept inside the edit. Text past the new end keeps its
 * length and moves back so it ends with the edit.
 */
export function fitOverlays(
  overlays: readonly TextOverlay[],
  editSec: number,
): TextOverlay[] {
  if (overlays.length === 0) return [];
  let changed = false;
  const fitted = overlays.map(o => {
    if (o.endSec <= editSec + 1e-6 && o.startSec >= 0) return o;
    changed = true;
    let length = Math.min(o.endSec - o.startSec, editSec);
    length = Math.max(Math.min(MIN_TEXT_SEC, editSec), length);
    let startSec = Math.max(0, o.startSec);
    let endSec = Math.min(editSec, startSec + length);
    if (endSec - startSec < length - 1e-6) {
      startSec = Math.max(0, editSec - length);
      endSec = editSec;
    }
    return { ...o, startSec: round3(startSec), endSec: round3(endSec) };
  });
  return changed ? fitted : [...overlays];
}

/** Texts on screen at [sec], last drawn (top) first. */
export function textsAt(
  overlays: readonly TextOverlay[],
  sec: number,
): TextOverlay[] {
  return overlays.filter(o => sec >= o.startSec && sec < o.endSec).reverse();
}

/** A point where text [o] is fully in (after its way in), to show it paused. */
export function textShowSec(o: TextOverlay): number {
  const style = getTextStyle(o.styleId);
  const length = o.endSec - o.startSec;
  return round3(o.startSec + Math.min(style.inSec + 0.1, length / 2));
}

/** A fresh overlay id. */
export function newTextId(now: number = Date.now()): string {
  return `text-${now.toString(36)}-${Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0')}`;
}

/**
 * True when `next` differs from `prev` only in the words of its texts (the
 * user is typing). Studio waits for a pause in typing before it rebuilds
 * the player, instead of reloading it after every few letters.
 */
export function onlyWordsChanged(
  prev: Timeline | null,
  next: Timeline | null,
): boolean {
  if (!prev || !next || prev === next) return false;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    if (key === 'overlays') continue;
    if (prev[key as keyof Timeline] !== next[key as keyof Timeline]) {
      return false;
    }
  }
  const a = prev.overlays;
  const b = next.overlays;
  if (a.length !== b.length) return false;
  let changed = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    const { text: wordsA, ...restA } = a[i];
    const { text: wordsB, ...restB } = b[i];
    if (JSON.stringify(restA) !== JSON.stringify(restB)) return false;
    if (wordsA !== wordsB) changed = true;
  }
  return changed;
}

/** Quick text animations, in the order they're offered. */
export const TEXT_MOTIONS: readonly PlainTextMotion[] = [
  'none',
  'fade',
  'pop',
  'slideUp',
  'typewriter',
  'bounce',
  'zoom',
  'twist',
  'flipUp',
  'wave',
  'spiral',
  'depthPop',
  'blurIn',
  'swing',
  'slamWord',
  'punch',
  'splitSlide',
  'stack',
  'maskUp',
  'typeCursor',
  'underline',
  'countUp',
  'trackIn',
];

/** The Circle style's animations (engine/textLayout.ts). */
export const CIRCLE_MOTIONS: readonly TextMotion[] = [
  'none',
  'fade',
  'drawOn',
  'flyPath',
  'spin',
];
/** The Stack style's animations (engine/textLayout.ts). */
export const STACK_MOTIONS: readonly TextMotion[] = [
  'none',
  'fade',
  'slam',
  'popWord',
  'slideAlt',
];

/** Each layout style's animations: none, fade, then its own (the first is its default). */
export const LAYOUT_MOTIONS: Record<TextLayoutKind, readonly TextMotion[]> = {
  circle: CIRCLE_MOTIONS,
  stack: STACK_MOTIONS,
  wave: ['none', 'fade', 'ripple', 'riseIn'],
  spiral: ['none', 'fade', 'unwind', 'spin'],
  steps: ['none', 'fade', 'stepIn', 'drop'],
  split: ['none', 'fade', 'slideApart', 'popWord'],
};

/** The animations offered for style [styleId], in order. */
export function textMotionsFor(styleId: string): readonly TextMotion[] {
  const layout = getTextStyle(styleId).layout;
  return layout ? LAYOUT_MOTIONS[layout] : TEXT_MOTIONS;
}

/** How a text looks at a moment of its time on screen. */
export type TextPose = {
  alpha: number;
  /** Offsets in em of the font size. */
  dxEm: number;
  dyEm: number;
  scale: number;
  /** Share of its characters shown (typewriter), 0–1. */
  reveal: number;
  /** A text cursor after the last shown character, 0–1 alpha (typeCursor). */
  cursor?: number;
  /** An underline under the block, drawn left to right, 0–1 (underline). */
  underline?: number;
};

const easeOut = (p: number): number => 1 - (1 - p) ** 3;
const easeOutExpo = (p: number): number => (p >= 1 ? 1 : 1 - 2 ** (-10 * p));
const easeOutBack = (p: number): number => {
  const c = 1.7;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};
const easeOutBounce = (p: number): number => {
  const n = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p - 1.5 / d) ** 2 + 0.75;
  if (p < 2.5 / d) return n * (p - 2.25 / d) ** 2 + 0.9375;
  return n * (p - 2.625 / d) ** 2 + 0.984375;
};
/** Ways in of the quick presets, seconds (out: OUT_SEC). */
const IN_SEC: Record<TextMotion, number> = {
  none: 0,
  fade: 0.4,
  pop: 0.35,
  slideUp: 0.4,
  typewriter: 1.2,
  bounce: 0.7,
  zoom: 0.4,
  // Per-letter presets come in letter by letter (letterPoseAt); the block
  // itself only fades out.
  twist: 0,
  flipUp: 0,
  wave: 0,
  spiral: 0,
  depthPop: 0,
  blurIn: 0,
  swing: 0,
  // Circle and Stack place and move each piece themselves (textLayout.ts).
  spin: 0,
  flyPath: 0,
  drawOn: 0,
  slam: 0,
  popWord: 0,
  slideAlt: 0,
  ripple: 0,
  riseIn: 0,
  unwind: 0,
  stepIn: 0,
  drop: 0,
  slideApart: 0,
  slamWord: 0,
  splitSlide: 0,
  stack: 0,
  maskUp: 0,
  countUp: 0,
  trackIn: 0,
  punch: 0.5,
  typeCursor: 0.9,
  underline: 0.75,
};
const OUT_SEC = 0.3;
/** Cursor blinks this many times a second once typed (typeCursor). */
const CURSOR_BLINK_HZ = 2;
/** Underline: the text rises over this share of the way in, then the line sweeps. */
const UNDERLINE_TEXT = 0.45;

/**
 * Text [o]'s pose at edit second [sec]: its preset (`animation`) or, with
 * none set, its style's own way in. One maths for the web preview, the web
 * export and (later) native.
 */
export function textMotionAt(o: TextOverlay, sec: number): TextPose {
  const style = getTextStyle(o.styleId);
  const L = TEXT_LAYOUT;
  const length = Math.max(1e-6, o.endSec - o.startSec);
  const t = sec - o.startSec;
  const pose: TextPose = { alpha: 1, dxEm: 0, dyEm: 0, scale: 1, reveal: 1 };
  const motion = o.animation;
  const inSec = motion ? Math.min(IN_SEC[motion], length / 2) : style.inSec;
  const outSec = motion ? Math.min(OUT_SEC, length / 3) : style.outSec;
  const p = inSec > 0 ? clamp(t / inSec, 0, 1) : 1;
  const q = outSec > 0 ? clamp((o.endSec - sec) / outSec, 0, 1) : 1;
  const e = easeOut(p);
  if (motion === 'none') return pose;
  pose.alpha = Math.min(p, q);
  switch (motion ?? style.animation) {
    case 'pop':
      pose.scale = motion
        ? 0.5 + 0.5 * easeOutBack(p)
        : L.popFrom + (1 - L.popFrom) * e;
      break;
    case 'slideUp':
      pose.dyEm = 0.6 * (1 - e);
      break;
    case 'rise':
      pose.dyEm = L.riseEm * (1 - e);
      break;
    case 'slide':
      pose.dxEm = -L.slideEm * (1 - e);
      break;
    case 'drift':
      pose.scale = 1 + L.driftScale * clamp(t / length, 0, 1);
      break;
    case 'typewriter':
      pose.reveal = p;
      pose.alpha = q;
      break;
    case 'bounce':
      pose.dyEm = -0.9 * (1 - easeOutBounce(p));
      pose.alpha = Math.min(1, p * 4, q);
      break;
    case 'zoom':
      pose.scale = 1.6 - 0.6 * e;
      break;
    case 'punch':
      // Lands big, dips under, settles: a damped spring on the scale.
      pose.scale =
        p >= 1 ? 1 : 1 + 0.5 * Math.exp(-6 * p) * Math.cos(2.6 * Math.PI * p);
      pose.alpha = Math.min(1, p * 5, q);
      break;
    case 'typeCursor': {
      pose.reveal = p;
      pose.alpha = q;
      const typed = Math.max(0, t - inSec);
      // Solid while typing, then blinks.
      pose.cursor =
        p < 1 ? 1 : Math.floor(typed * CURSOR_BLINK_HZ * 2) % 2 === 0 ? 1 : 0;
      break;
    }
    case 'underline': {
      const a = clamp(p / UNDERLINE_TEXT, 0, 1);
      pose.dyEm = 0.3 * (1 - easeOut(a));
      pose.alpha = Math.min(a * 2, q);
      pose.underline = easeOutExpo(
        clamp((p - UNDERLINE_TEXT) / (1 - UNDERLINE_TEXT), 0, 1),
      );
      break;
    }
    default:
      break;
  }
  return pose;
}

/** Longest any way in takes (letters: stagger cap + LETTER_IN_SEC; Draw on, Unwind). */
const SETTLE_SEC = 1.8;

/**
 * A moment when text [o] is fully in and not yet going: its way in done
 * (SETTLE_SEC, or less on a short text) and before its fade out. Editors
 * show a paused text here so a way in never hides it.
 */
export function textSettledSec(
  o: Pick<TextOverlay, 'startSec' | 'endSec'>,
): number {
  const length = Math.max(0, o.endSec - o.startSec);
  return (
    o.startSec + Math.max(0, Math.min(SETTLE_SEC, length - OUT_SEC - 0.01))
  );
}

/** Presets drawn letter by letter (`letterPoseAt`). */
const LETTER_MOTIONS: ReadonlySet<TextMotion> = new Set([
  'twist',
  'flipUp',
  'wave',
  'spiral',
  'depthPop',
  'blurIn',
  'swing',
  'slamWord',
  'splitSlide',
  'stack',
  'maskUp',
  'countUp',
  'trackIn',
]);
/** Letter presets that move whole words together (the word's place staggers). */
const WORD_MOTIONS: ReadonlySet<TextMotion> = new Set([
  'slamWord',
  'splitSlide',
  'stack',
]);

/** True when [o] is drawn letter by letter. */
export function isLetterMotion(o: Pick<TextOverlay, 'animation'>): boolean {
  return o.animation !== undefined && LETTER_MOTIONS.has(o.animation);
}

/**
 * One letter's pose. A fake 3D turn is a 2D squash: a turn about Y scales
 * x by cos, about X scales y, so every renderer draws it with an affine
 * transform. Offsets and the rotation origin are in em of the font size,
 * from the letter's centre; rotation is clockwise degrees.
 */
export type LetterPose = {
  alpha: number;
  dxEm: number;
  dyEm: number;
  scaleX: number;
  scaleY: number;
  rotateDeg: number;
  /** Where it turns about, below (+) or above (−) its centre, em. */
  originYEm: number;
  /** Blur radius, em (0: none). */
  blurEm: number;
  /** Clip the letter to its line's box, so it rises from behind it (maskUp). */
  clipLine?: boolean;
  /** Draw a digit this many steps on (0–9 rolling, countUp); other characters ignore it. */
  digitShift?: number;
};

/** Each letter's way in, seconds, and the most the stagger may add. */
export const LETTER_IN_SEC = 0.55;
export const LETTER_STAGGER_SEC = 0.04;
const STAGGER_CAP_SEC = 0.6;

const REST: LetterPose = {
  alpha: 1,
  dxEm: 0,
  dyEm: 0,
  scaleX: 1,
  scaleY: 1,
  rotateDeg: 0,
  originYEm: 0,
  blurEm: 0,
};

/**
 * Seconds between the starts of [count] pieces of text [o] coming in one
 * after another: [step] (LETTER_STAGGER_SEC), less for many pieces so the
 * last starts within STAGGER_CAP_SEC (or half a short text).
 */
export function staggerSec(
  o: Pick<TextOverlay, 'startSec' | 'endSec'>,
  count: number,
  step: number = LETTER_STAGGER_SEC,
): number {
  if (count <= 1) return 0;
  const length = Math.max(1e-6, o.endSec - o.startSec);
  return Math.min(step, Math.min(STAGGER_CAP_SEC, length / 2) / (count - 1));
}

/**
 * Letter [index] of [count] of text [o] at edit second [sec], for the
 * per-letter presets (`isLetterMotion`; others get the rest pose). Letters
 * start LETTER_STAGGER_SEC apart (less for long texts, so the last one
 * starts within STAGGER_CAP_SEC) and take LETTER_IN_SEC each, eased out; the
 * block's fade out comes from `textMotionAt`. Spaces count as letters.
 */
export function letterPoseAt(
  o: TextOverlay,
  sec: number,
  index: number,
  count: number,
  word?: { index: number; count: number },
): LetterPose {
  if (!isLetterMotion(o)) return REST;
  if (o.animation && WORD_MOTIONS.has(o.animation)) {
    return wordPoseAt(o, sec, word ?? { index, count });
  }
  const length = Math.max(1e-6, o.endSec - o.startSec);
  const inSec = Math.min(LETTER_IN_SEC, length / 2);
  // Some letter presets move as one (no stagger) or take longer.
  const own = LETTER_TIMING[o.animation ?? 'none'];
  const t =
    sec - o.startSec - index * (own ? own.stagger : staggerSec(o, count));
  const p = clamp(t / (own ? Math.min(own.inSec, length / 2) : inSec), 0, 1);
  const e = easeOutExpo(p);
  const fade = clamp(p * 2.5, 0, 1);
  const pose: LetterPose = { ...REST, alpha: fade };
  const turn = (deg: number): number => Math.cos((deg * Math.PI) / 180);
  switch (o.animation) {
    case 'twist':
      // Turns in about Y from edge-on.
      pose.scaleX = Math.max(0.02, turn(90 * (1 - e)));
      pose.dxEm = 0.15 * (1 - e);
      break;
    case 'flipUp':
      // Turns up about X from below, flat at first.
      pose.scaleY = Math.max(0.02, turn(90 * (1 - e)));
      pose.originYEm = 0.5;
      pose.dyEm = 0.35 * (1 - e);
      break;
    case 'wave': {
      // Comes up, then bobs: a sine running through the letters.
      pose.dyEm = 0.5 * (1 - e);
      const settle = clamp(t / inSec, 0, 1);
      pose.dyEm +=
        -0.1 *
        settle *
        Math.sin(2 * Math.PI * 0.9 * Math.max(0, t) - index * 0.6);
      break;
    }
    case 'spiral': {
      const s = Math.max(0, easeOutBack(p));
      pose.scaleX = s;
      pose.scaleY = s;
      pose.rotateDeg = -200 * (1 - e);
      break;
    }
    case 'depthPop': {
      // From in front of the screen: big, a little high, settles back.
      const s = 1 + 0.6 * (1 - e);
      pose.scaleX = s;
      pose.scaleY = s * (1 + 0.12 * (1 - e));
      pose.dyEm = -0.15 * (1 - e);
      break;
    }
    case 'blurIn':
      pose.blurEm = 0.25 * (1 - e);
      pose.alpha = clamp(p * 1.6, 0, 1);
      break;
    case 'maskUp':
      // Rises from behind the line it sits on (clipped to the line box).
      pose.alpha = 1;
      pose.dyEm = 1.05 * (1 - e);
      pose.clipLine = true;
      break;
    case 'countUp': {
      // Digits roll up through the numbers and land on their own; the
      // rest fades in. Later digits roll longer, like an odometer.
      const rolls = 10 + 4 * index;
      pose.digitShift = Math.round((1 - e) * rolls) % 10;
      pose.blurEm = 0.05 * (1 - e);
      pose.alpha = clamp(p * 4, 0, 1);
      break;
    }
    case 'trackIn': {
      // Letters spread wide and soft, drawing together into focus.
      const fromMiddle = index - (count - 1) / 2;
      pose.dxEm = 0.55 * fromMiddle * (1 - e);
      pose.blurEm = 0.18 * (1 - e);
      pose.alpha = clamp(p * 1.4, 0, 1);
      break;
    }
    case 'swing': {
      // A pendulum hung from its top edge, damped.
      const tt = Math.max(0, t);
      pose.rotateDeg = 70 * Math.exp(-4.5 * tt) * Math.cos(9 * tt);
      pose.originYEm = -0.5;
      break;
    }
    default:
      break;
  }
  if (
    p >= 1 &&
    t >= inSec &&
    o.animation !== 'wave' &&
    o.animation !== 'swing'
  ) {
    return REST;
  }
  return pose;
}

/** Letter presets with their own way in (seconds) and stagger. */
const LETTER_TIMING: Partial<
  Record<TextMotion, { inSec: number; stagger: number }>
> = {
  maskUp: { inSec: 0.5, stagger: 0.025 },
  countUp: { inSec: 0.9, stagger: 0.05 },
  trackIn: { inSec: 0.9, stagger: 0 },
};

/** Each word's way in (seconds) and the gap between words, per word preset. */
const WORD_TIMING: Partial<Record<TextMotion, { inSec: number; gap: number }>> =
  {
    slamWord: { inSec: 0.32, gap: 0.16 },
    splitSlide: { inSec: 0.45, gap: 0.08 },
    stack: { inSec: 0.35, gap: 0.18 },
  };
/** The last word starts within this (long texts get tighter gaps). */
const WORD_CAP_SEC = 0.9;

/** A letter of word [word] for the word presets: every letter of a word moves together. */
function wordPoseAt(
  o: TextOverlay,
  sec: number,
  word: { index: number; count: number },
): LetterPose {
  const timing = WORD_TIMING[o.animation ?? 'slamWord'] ?? {
    inSec: 0.32,
    gap: 0.16,
  };
  const length = Math.max(1e-6, o.endSec - o.startSec);
  const inSec = Math.min(timing.inSec, length / 2);
  const gap =
    word.count > 1
      ? Math.min(
          timing.gap,
          Math.min(WORD_CAP_SEC, length / 2) / (word.count - 1),
        )
      : 0;
  const t = sec - o.startSec - word.index * gap;
  const p = clamp(t / inSec, 0, 1);
  if (p >= 1) return REST;
  const e = easeOutExpo(p);
  const pose: LetterPose = { ...REST, alpha: clamp(p * 4, 0, 1) };
  switch (o.animation) {
    case 'slamWord': {
      // Drops from big onto the frame and digs in a little (overshoot).
      const s = 2.4 - 1.4 * easeBack(p, 1.2);
      pose.scaleX = s;
      pose.scaleY = s;
      break;
    }
    case 'splitSlide':
      // Words come in from alternate sides.
      pose.dxEm = (word.index % 2 === 0 ? -1 : 1) * 1.6 * (1 - e);
      break;
    case 'stack': {
      // Each word pops up into place after the one before.
      const s = Math.max(0, easeBack(p, 2));
      pose.scaleX = s;
      pose.scaleY = s;
      pose.dyEm = 0.4 * (1 - e);
      break;
    }
    default:
      break;
  }
  return pose;
}

/** Ease out with an overshoot of strength [c]. */
function easeBack(p: number, c: number): number {
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
}

import type { Aspect, PresetId, TargetDurationSec } from '../types/timeline';

/**
 * "Ask about your edit" (Your edit screen): not a chatbot. Typed text or a
 * chip is matched on the phone to a fixed list of things the engine can
 * already do; anything else gets a list of what it can do. Pure.
 */
export type AskCommand =
  | { kind: 'length'; sec: TargetDurationSec }
  | { kind: 'shorter' }
  | { kind: 'longer' }
  | { kind: 'style'; preset: PresetId }
  | { kind: 'shape'; aspect: Aspect }
  | { kind: 'music' }
  | { kind: 'undo' };

const LENGTHS: readonly TargetDurationSec[] = [15, 30, 60];

/** Lower case, curly quotes straightened, single spaces. */
const clean = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9:'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const has = (text: string, ...words: string[]): boolean =>
  words.some(w => new RegExp(`(^| )${w}( |$)`).test(text));

function lengthIn(text: string): TargetDurationSec | null {
  if (has(text, 'a minute', 'one minute', '1 minute', '1 min')) return 60;
  const m = /(^| )(\d+) ?(s|sec|secs|second|seconds)?( |$)/.exec(text);
  const n = m ? Number(m[2]) : NaN;
  return LENGTHS.find(l => l === n) ?? null;
}

const TALL = [
  '9:16',
  'tall',
  'vertical',
  'portrait',
  'story',
  'stories',
  'reels',
  'shorts',
];
const SQUARE = ['1:1', 'square'];
const WIDE = [
  '16:9',
  'wide',
  'widescreen',
  'landscape',
  'youtube',
  'horizontal',
  'tv',
];
const PEOPLE = [
  'faces',
  'face',
  'people',
  'friends',
  'family',
  'smiles',
  'smiling',
];
const SCENIC = [
  'calm',
  'calmer',
  'scenic',
  'scenery',
  'views',
  'view',
  'slower',
  'relaxed',
];
const ACTION = [
  'action',
  'energy',
  'energetic',
  'exciting',
  'motion',
  'faster',
  'punchy',
  'hype',
];

function shapeIn(text: string): Aspect | null {
  if (has(text, ...TALL)) return '9:16';
  if (has(text, ...SQUARE)) return '1:1';
  if (has(text, ...WIDE)) return '16:9';
  return null;
}

function styleIn(text: string): PresetId | null {
  if (has(text, ...PEOPLE)) return 'people';
  if (has(text, ...SCENIC)) return 'scenic';
  if (has(text, ...ACTION)) return 'action';
  return null;
}

/**
 * What [text] asks for, or null if it matches nothing on the list. Shape
 * words win over style words ("a wide view" is a shape), and a plain number
 * is a length.
 */
export function parseAsk(text: string): AskCommand | null {
  const t = clean(text);
  if (t === '') return null;
  if (has(t, 'undo', 'go back', 'put it back', 'change it back')) {
    return { kind: 'undo' };
  }
  if (has(t, 'music', 'song', 'track', 'soundtrack', 'tune')) {
    return { kind: 'music' };
  }
  const shape = shapeIn(t);
  if (shape) return { kind: 'shape', aspect: shape };
  const sec = lengthIn(t);
  if (sec) return { kind: 'length', sec };
  if (has(t, 'shorter', 'shorten', 'quicker')) return { kind: 'shorter' };
  if (has(t, 'longer', 'lengthen')) return { kind: 'longer' };
  const preset = styleIn(t);
  if (preset) return { kind: 'style', preset };
  return null;
}

/** The next length down (shorter) or up (longer), or null at the end. */
export function stepLength(
  current: TargetDurationSec,
  dir: 'shorter' | 'longer',
): TargetDurationSec | null {
  const i = LENGTHS.indexOf(current) + (dir === 'shorter' ? -1 : 1);
  return LENGTHS[i] ?? null;
}

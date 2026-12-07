/**
 * Stand-in art for an edit without a still yet (still being made): a soft gradient, picked by the edit's id so each
 * edit keeps its own look. This is footage stand-in, not UI color, so it
 * doesn't use the theme tokens.
 */
const TONES = {
  sunset: ['#F6B44B', '#C0485A', '#2A1420'],
  night: ['#3B4A7A', '#1E2440', '#0E0F18'],
  road: ['#7FB2E5', '#C9A15A', '#4A3B2A'],
  interior: ['#D9D4CC', '#9C948A', '#4C4642'],
  snow: ['#E9F0F6', '#8FA6C4', '#3C4D66'],
  park: ['#A9C46A', '#5E7B3A', '#2A3520'],
  candle: ['#E6A06B', '#7A4A3A', '#2B1B18'],
} as const satisfies Record<string, readonly [string, string, string]>;

const TONE_LIST = Object.values(TONES);

/** Small stable hash of a string. */
export function hashString(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** A CSS background for this id. */
export function placeholderBackground(id: string): string {
  const [top, middle, bottom] = TONE_LIST[hashString(id) % TONE_LIST.length];
  return `linear-gradient(170deg, ${top} 0%, ${middle} 55%, ${bottom} 100%)`;
}

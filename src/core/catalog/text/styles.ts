import data from '../../../assets/text/styles.json';
import type { TextAlign } from '../../types/timeline';

/**
 * Title styles (§14b Phase 12): one font + one way of coming in each.
 * The data lives in `packages/core/assets/text/styles.json`, which
 * the Android and iOS renderers read too (iOS bundles the same folder), so
 * there is one definition. Labels are in i18n (`strings.text.styles`).
 */

export type TextBackground = 'none' | 'box' | 'band' | 'card';
export type TextAnimation = 'fade' | 'rise' | 'slide' | 'pop' | 'drift';

/** How a style places its words (absent: one block of lines). */
export type TextLayoutKind =
  | 'circle'
  | 'stack'
  | 'wave'
  | 'spiral'
  | 'steps'
  | 'split';

export type TextStyle = {
  id: string;
  layout?: TextLayoutKind;
  /** Path under the app's assets, e.g. "fonts/Anton-Regular.ttf". */
  font: string;
  /** Font size as a fraction of the frame's short side. */
  size: number;
  lineHeight: number;
  /** Letter spacing, em. */
  tracking: number;
  caps: boolean;
  color: string;
  align: TextAlign;
  /** Where new text of this style goes, 0–1 of the frame. */
  x: number;
  y: number;
  background: TextBackground;
  fill: string;
  fillAlpha: number;
  shadow: boolean;
  animation: TextAnimation;
  inSec: number;
  outSec: number;
};

export const TEXT_STYLES: readonly TextStyle[] = data.styles as TextStyle[];
/**
 * Circle and Stack (owner, 2026-12-02): kept apart from TEXT_STYLES so a
 * renderer offers them only once it draws them (engine/textLayout.ts).
 */
export const LAYOUT_TEXT_STYLES: readonly TextStyle[] =
  data.layoutStyles as TextStyle[];
export const DEFAULT_TEXT_STYLE_ID = 'marquee';

export function getTextStyle(id: string): TextStyle {
  return (
    TEXT_STYLES.find(s => s.id === id) ??
    LAYOUT_TEXT_STYLES.find(s => s.id === id) ??
    (TEXT_STYLES.find(s => s.id === DEFAULT_TEXT_STYLE_ID) as TextStyle)
  );
}

/** React Native font family of a style's font file ("fonts/Anton-Regular.ttf" → "Anton-Regular"). */
export function fontFamilyOf(style: TextStyle): string {
  return style.font.replace(/^.*\//, '').replace(/\.ttf$/, '');
}

/** Text colours offered in the Text tool, our palette (§3.1). */
export const TEXT_COLORS: readonly string[] = [
  '#FFFFFF',
  '#F7EFF0',
  '#F2A9BE',
  '#E8B96C',
  '#A9BDF6',
  '#9BD8B1',
  '#8E2A48',
  '#100B0C',
];

/**
 * Text colour the renderers put on a coloured band ("tag"): near-black on
 * light fills, white on dark (TextColors.onFill in Kotlin / Swift).
 */
export function textOnFill(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma > 0.5 ? '#100B0C' : '#FFFFFF';
}

/** Layout constants shared with native (see styles.json "layout"). */
export const TEXT_LAYOUT = data.layout;

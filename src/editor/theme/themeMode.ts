/**
 * Theme modes, as on the phone: Night (default), Light, or follow the
 * computer. `?theme=light` in the URL previews a theme without saving it.
 * public/theme-init.js applies the same rules before the first paint.
 */
export type ThemeMode = 'night' | 'light' | 'system';

export const THEME_MODES: readonly ThemeMode[] = ['night', 'light', 'system'];

/** localStorage key for the chosen mode. */
export const THEME_KEY = 'stellar.theme';

export function isThemeMode(value: unknown): value is ThemeMode {
  return THEME_MODES.includes(value as ThemeMode);
}

/** The URL's `?theme=` wins, then the saved choice, then Night. */
export function resolveTheme(search: string, saved: string | null): ThemeMode {
  const fromUrl = new URLSearchParams(search).get('theme');
  if (isThemeMode(fromUrl)) return fromUrl;
  if (isThemeMode(saved)) return saved;
  return 'night';
}

/** Saves the mode; a blocked storage just means it isn't remembered. */
export function saveTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Private window or site data off: the choice lasts until reload.
  }
}

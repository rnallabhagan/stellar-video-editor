/** Theme modes, as on the phone: Night (default), Light, or follow the device. */
export type ThemeMode = 'night' | 'light' | 'system';

export const THEME_MODES: readonly ThemeMode[] = ['night', 'light', 'system'];

export function isThemeMode(value: unknown): value is ThemeMode {
  return THEME_MODES.includes(value as ThemeMode);
}

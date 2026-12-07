import { isThemeMode } from '../themeMode';

describe('theme mode', () => {
  it('knows the three modes', () => {
    expect(['night', 'light', 'system'].every(isThemeMode)).toBe(true);
    expect(isThemeMode('pink')).toBe(false);
    expect(isThemeMode(undefined)).toBe(false);
  });
});

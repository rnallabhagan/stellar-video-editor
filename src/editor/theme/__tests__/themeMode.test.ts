import { resolveTheme, saveTheme, THEME_KEY } from '../themeMode';

const CASES: [search: string, saved: string | null, expected: string][] = [
  ['', null, 'night'],
  ['', 'light', 'light'],
  ['', 'system', 'system'],
  ['?theme=light', 'night', 'light'],
  ['?theme=night', 'light', 'night'],
  ['?theme=pink', 'light', 'light'],
  ['', 'pink', 'night'],
];

describe('theme mode', () => {
  it.each(CASES)('search %j + saved %j → %s', (search, saved, expected) => {
    expect(resolveTheme(search, saved)).toBe(expected);
  });

  it('saves the choice', () => {
    saveTheme('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
  });
});

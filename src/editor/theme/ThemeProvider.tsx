import {
  useCallback,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ThemeContext, type ThemeState } from './themeContext';
import { isThemeMode, saveTheme, type ThemeMode } from './themeMode';

/** The mode theme-init.js already put on <html>, or Night. */
function initialMode(): ThemeMode {
  const current = document.documentElement.dataset.theme;
  return isThemeMode(current) ? current : 'night';
}

/**
 * Keeps <html data-theme> and the saved choice in step with React. Colors
 * come from CSS variables (styles/tokens.css), so components never need to
 * know the theme to draw themselves.
 */
export function ThemeProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const [mode, setModeState] = useState<ThemeMode>(initialMode);

  const setMode = useCallback((next: ThemeMode) => {
    document.documentElement.dataset.theme = next;
    saveTheme(next);
    setModeState(next);
  }, []);

  const value = useMemo<ThemeState>(() => ({ mode, setMode }), [mode, setMode]);
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

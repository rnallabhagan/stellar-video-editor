import { createContext, useContext } from 'react';
import type { ThemeMode } from './themeMode';

export interface ThemeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

export const ThemeContext = createContext<ThemeState | null>(null);

/** The current theme mode and a setter (inside <ThemeProvider>). */
export function useTheme(): ThemeState {
  const state = useContext(ThemeContext);
  if (!state) throw new Error('useTheme must be used inside <ThemeProvider>.');
  return state;
}

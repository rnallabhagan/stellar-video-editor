import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ThemeContext, type ThemeState } from './themeContext';
import type { ThemeMode } from './themeMode';

/**
 * The editor's theme. Colors come from CSS variables (styles/tokens.css)
 * under the editor's own frame (`data-theme`), never the host page's.
 */
export function ThemeProvider({
  mode: initialMode = 'night',
  children,
}: {
  /** The host's choice; Night by default. */
  mode?: ThemeMode;
  children: ReactNode;
}): ReactElement {
  const [mode, setMode] = useState<ThemeMode>(initialMode);
  const value = useMemo<ThemeState>(() => ({ mode, setMode }), [mode]);
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

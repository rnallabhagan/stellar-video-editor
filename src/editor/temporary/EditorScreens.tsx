/**
 * Temporary: picks the copied screen for the navigator's path. Paths
 * outside the editor (Home, Chosen clips) call [onLeave] instead.
 */
import { useEffect, type ReactElement } from 'react';
import { BestPartsScreen } from '../features/best-parts/BestPartsScreen';
import { EditVideoScreen } from '../features/edit-video/EditVideoScreen';
import { MakingVideoScreen } from '../features/making-video/MakingVideoScreen';
import { matchPath, useLocation } from './router';

export function EditorScreens({
  onLeave,
}: {
  onLeave?: (pathname: string) => void;
}): ReactElement | null {
  const { pathname } = useLocation();
  const at = (pattern: string): boolean =>
    matchPath(pattern, pathname) !== null;

  const screen = at('/new/making')
    ? 'making'
    : at('/edit/:id/best-parts')
    ? 'bestParts'
    : at('/edit/:id') || at('/edit/:id/speed')
    ? 'edit'
    : null;

  useEffect(() => {
    if (!screen) onLeave?.(pathname);
  }, [screen, pathname, onLeave]);

  if (screen === 'making') return <MakingVideoScreen />;
  if (screen === 'bestParts') return <BestPartsScreen />;
  if (screen === 'edit') return <EditVideoScreen />;
  return null;
}

import { useEffect, useRef } from 'react';
import { isTypingTarget, matchesShortcut } from './shortcuts';

/**
 * Runs `action` when the shortcut (e.g. "mod+O") is pressed anywhere on
 * the page, except while typing in a field. The browser's own action for
 * those keys (⌘O = open a file in the browser) is prevented.
 */
export function useShortcut(shortcut: string, action: () => void): void {
  // Latest action without re-adding the listener on every render.
  const actionRef = useRef(action);
  useEffect(() => {
    actionRef.current = action;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || isTypingTarget(event.target)) return;
      if (!matchesShortcut(event, shortcut)) return;
      event.preventDefault();
      actionRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcut]);
}

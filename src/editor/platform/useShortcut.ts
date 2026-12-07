import { useEffect, useRef } from 'react';
import { useKeyTarget } from '../app/frame';
import { isTypingTarget, matchesShortcut } from './shortcuts';

/**
 * Runs `action` when the shortcut (e.g. "mod+O") is pressed while focus is
 * in the editor, except while typing in a field. The browser's own action for
 * those keys (⌘O = open a file in the browser) is prevented.
 */
export function useShortcut(shortcut: string, action: () => void): void {
  // Latest action without re-adding the listener on every render.
  const actionRef = useRef(action);
  useEffect(() => {
    actionRef.current = action;
  });

  const target = useKeyTarget();
  useEffect(() => {
    const onKeyDown = (event: Event): void => {
      if (!(event instanceof KeyboardEvent)) return;
      if (event.repeat || isTypingTarget(event.target)) return;
      if (!matchesShortcut(event, shortcut)) return;
      event.preventDefault();
      actionRef.current();
    };
    target.addEventListener('keydown', onKeyDown);
    return () => target.removeEventListener('keydown', onKeyDown);
  }, [shortcut, target]);
}

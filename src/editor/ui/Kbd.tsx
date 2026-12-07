import type { ReactElement } from 'react';
import { shortcutLabel } from '../platform/shortcuts';
import styles from './Kbd.module.css';

/** A shortcut chip inside a button, e.g. "⌘O" (screen readers skip it;
 * the button carries aria-keyshortcuts instead). */
export function Kbd({ shortcut }: { shortcut: string }): ReactElement {
  return (
    <kbd className={styles.kbd} aria-hidden="true">
      {shortcutLabel(shortcut)}
    </kbd>
  );
}

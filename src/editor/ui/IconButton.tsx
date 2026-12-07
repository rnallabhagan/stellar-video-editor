import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react';
import styles from './IconButton.module.css';

interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Read out by screen readers and shown as the hover tooltip. */
  label: string;
  /** Keyboard shortcut shown in the tooltip, e.g. "?" or "⌘O". */
  shortcut?: string;
  children: ReactNode;
}

/** A round button holding just an icon (or a glyph like "?"). */
export function IconButton({
  label,
  shortcut,
  children,
  className,
  type = 'button',
  ...rest
}: IconButtonProps): ReactElement {
  return (
    <button
      {...rest}
      type={type}
      className={className ? `${styles.button} ${className}` : styles.button}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      {children}
    </button>
  );
}

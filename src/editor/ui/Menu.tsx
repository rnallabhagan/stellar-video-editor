import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import { useLayer } from '../app/frame';
import { deepActiveElement } from '../platform/activeElement';
import { Icon, type IconName } from './Icon';
import styles from './Menu.module.css';

export type MenuItem = {
  id: string;
  label: string;
  icon: IconName;
  /** Shown on the right, e.g. "⌘D" (only for shortcuts that really work). */
  shortcut?: string;
  /** Destructive (Delete): drawn in the danger color. */
  danger?: boolean;
  /** Starts a new group (a line above it). */
  separated?: boolean;
  /** Greyed and skipped (Redo with nothing to redo). */
  disabled?: boolean;
  /** An on / off item (a check when on). */
  checked?: boolean;
  onSelect: () => void;
};

interface MenuProps {
  /** Read out for the whole menu, e.g. "Coast weekend". */
  label: string;
  items: readonly MenuItem[];
  /** A small heading over the items ("CLIP 3 · ANA’S CAKE"); `label` names the menu for screen readers. */
  title?: string;
  /** Where it opens: the pointer (right-click) or below the ··· button. */
  at: { x: number; y: number };
  onClose: () => void;
  /** In a menu bar: ← / → open the menu beside this one. */
  onSideways?: (direction: -1 | 1) => void;
}

const EDGE = 8;

/**
 * A context menu (right-click or ···): arrow keys move, Enter picks,
 * Escape / Tab / a click outside close it, and focus goes back to what
 * opened it.
 */
export function Menu({
  label,
  items,
  title,
  at,
  onClose,
  onSideways,
}: MenuProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(at);
  const layer = useLayer();
  const opener = useRef<Element | null>(
    typeof document === 'undefined' ? null : deepActiveElement(),
  );

  // Keep it on screen.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const { width, height } = menu.getBoundingClientRect();
    setPosition({
      x: Math.max(EDGE, Math.min(at.x, window.innerWidth - width - EDGE)),
      y: Math.max(EDGE, Math.min(at.y, window.innerHeight - height - EDGE)),
    });
  }, [at]);

  useEffect(() => {
    const returnTo = opener.current;
    ref.current
      ?.querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')
      ?.focus();
    const onPointerDown = (event: PointerEvent): void => {
      // The path, not the target: inside a shadow root the page sees only its host.
      const menu = ref.current;
      if (!menu || !event.composedPath().includes(menu)) onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      if (returnTo instanceof HTMLElement) returnTo.focus();
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>(
        '[role^="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    const current = buttons.indexOf(deepActiveElement() as HTMLButtonElement);
    const move = (to: number): void => {
      event.preventDefault();
      buttons[(to + buttons.length) % buttons.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(current + 1);
    else if (event.key === 'ArrowUp') move(current - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(buttons.length - 1);
    else if (
      onSideways &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault();
      onSideways(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className={styles.menu}
      style={{ left: position.x, top: position.y }}
      onKeyDown={onKeyDown}
    >
      {title ? (
        <p className={styles.title} aria-hidden="true">
          {title}
        </p>
      ) : null}
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={item.checked}
          disabled={item.disabled}
          className={[
            styles.item,
            item.danger ? styles.danger : '',
            item.separated ? styles.separated : '',
          ].join(' ')}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          <Icon name={item.icon} size={18} />
          <span className={styles.label}>{item.label}</span>
          {item.checked ? (
            <Icon name="check" size={16} className={styles.check} />
          ) : null}
          {item.shortcut ? (
            <kbd className={styles.shortcut}>{item.shortcut}</kbd>
          ) : null}
        </button>
      ))}
    </div>,
    layer,
  );
}

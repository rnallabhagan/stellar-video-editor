import { useRef, useState, type ReactElement } from 'react';
import { Menu, type MenuItem } from '../../ui/Menu';
import styles from './EditorTopBar.module.css';

export type BarMenu = { id: string; label: string; items: readonly MenuItem[] };

/**
 * File · Edit · View · Help (design 05, states 1–3): each opens its menu
 * below it; ← → inside a menu go to the one beside it, as in other editors.
 */
export function MenuBar({
  label,
  menus,
}: {
  label: string;
  menus: readonly BarMenu[];
}): ReactElement {
  const [open, setOpen] = useState<{
    index: number;
    at: { x: number; y: number };
  } | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const placeOf = (i: number): { x: number; y: number } => {
    const r = buttons.current[i]?.getBoundingClientRect();
    return { x: r ? r.left : 0, y: r ? r.bottom + 6 : 0 };
  };

  return (
    <nav aria-label={label} className={styles.menus}>
      {menus.map((menu, i) => (
        <button
          key={menu.id}
          ref={el => {
            buttons.current[i] = el;
          }}
          type="button"
          className={styles.menuButton}
          aria-haspopup="menu"
          aria-expanded={open?.index === i}
          onClick={() =>
            setOpen(o => (o?.index === i ? null : { index: i, at: placeOf(i) }))
          }
        >
          {menu.label}
        </button>
      ))}
      {open === null ? null : (
        <Menu
          key={menus[open.index].id}
          label={menus[open.index].label}
          items={menus[open.index].items}
          at={open.at}
          onClose={() => setOpen(null)}
          onSideways={direction => {
            const next = (open.index + direction + menus.length) % menus.length;
            setOpen({ index: next, at: placeOf(next) });
          }}
        />
      )}
    </nav>
  );
}

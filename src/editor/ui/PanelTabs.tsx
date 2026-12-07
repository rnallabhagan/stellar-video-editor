import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { Icon, type IconName } from './Icon';
import { tabId, tabPanelId } from './panelTabIds';
import styles from './PanelTabs.module.css';

export type PanelTab<T extends string> = {
  id: T;
  icon: IconName;
  label: string;
};

/**
 * Big-icon tabs at the top of a side panel (the selected clip, Video
 * settings): icon over a short label, at least 56 px to hit. A tablist:
 * ← → move and pick, Home / End jump. The panel below is
 * `tabPanelId(idPrefix)`, labelled by `tabId(idPrefix, value)`.
 */
export function PanelTabs<T extends string>({
  label,
  idPrefix,
  tabs,
  value,
  onChange,
}: {
  label: string;
  idPrefix: string;
  tabs: readonly PanelTab<T>[];
  value: T;
  onChange: (value: T) => void;
}): ReactElement {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (event: KeyboardEvent, i: number): void => {
    const n = tabs.length;
    const to =
      event.key === 'ArrowRight'
        ? (i + 1) % n
        : event.key === 'ArrowLeft'
        ? (i - 1 + n) % n
        : event.key === 'Home'
        ? 0
        : event.key === 'End'
        ? n - 1
        : -1;
    if (to < 0) return;
    event.preventDefault();
    refs.current[to]?.focus();
    onChange(tabs[to].id);
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={styles.tabs}
      style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}
    >
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          ref={el => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={tabId(idPrefix, tab.id)}
          aria-selected={value === tab.id}
          aria-controls={tabPanelId(idPrefix)}
          tabIndex={value === tab.id ? 0 : -1}
          className={styles.tab}
          onClick={() => onChange(tab.id)}
          onKeyDown={e => onKey(e, i)}
        >
          <Icon name={tab.icon} size={24} />
          {tab.label}
        </button>
      ))}
    </div>
  );
}

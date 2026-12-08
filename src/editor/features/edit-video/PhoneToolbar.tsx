import type { ReactElement } from 'react';
import { strings } from '../../i18n/en';
import { Icon, type IconName } from '../../ui/Icon';
import styles from './PhoneToolbar.module.css';

const t = strings.edit.phone;

export type PhoneTool = {
  id: string;
  label: string;
  icon: IconName;
  onSelect: () => void;
  disabled?: boolean;
};

/**
 * The phone's tool dock under the timeline: big icon-over-label buttons
 * (72 tall) that swipe sideways when they don't fit. It keeps one height
 * whatever it holds, so the timeline never moves under a finger.
 */
export function PhoneToolbar({
  label,
  tools,
}: {
  /** What the toolbar is for, read out ("Edit tools", "Clip tools"). */
  label: string;
  tools: readonly PhoneTool[];
}): ReactElement {
  return (
    <div className={styles.toolbar}>
      <div role="toolbar" aria-label={label} className={styles.tools}>
        {tools.map(tool => (
          <button
            key={tool.id}
            type="button"
            className={styles.tool}
            disabled={tool.disabled}
            onClick={tool.onSelect}
          >
            <Icon name={tool.icon} size={22} />
            <span>{tool.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The picked clip on a phone, in the timeline's top row: its name and
 * length, Delete and Done.
 */
export function PhoneClipHead({
  title,
  meta,
  onDelete,
  onDone,
}: {
  title: string;
  meta: string;
  /** Left out when the clip can't be deleted (the edit's only clip). */
  onDelete?: () => void;
  onDone: () => void;
}): ReactElement {
  return (
    <div className={styles.head}>
      <div className={styles.grow}>
        <b className={styles.title}>{title}</b>
        <small className={styles.meta}>{meta}</small>
      </div>
      {onDelete ? (
        <button
          type="button"
          className={styles.delete}
          aria-label={t.deleteClip}
          title={t.deleteClip}
          onClick={onDelete}
        >
          <Icon name="trash" size={20} />
        </button>
      ) : null}
      <button type="button" className={styles.done} onClick={onDone}>
        <Icon name="check" size={18} />
        {t.done}
      </button>
    </div>
  );
}

import type { ReactElement } from 'react';
import type { Aspect } from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Icon } from '../../ui/Icon';
import { AspectIcon } from './AspectIcon';
import { shortcutOf } from './editorKeys';
import styles from './EditorTopBar.module.css';

const t = strings.edit;

/**
 * Edit video's top bar: Close, the edit's name with the settings chip,
 * Undo / Redo, Export with its key.
 */
export function EditorTopBar({
  title,
  aspect,
  lengthText,
  settingsOpen,
  onSettings,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClose,
  canExport,
  onExport,
  undoLabel,
  redoLabel,
  exportHidden = false,
  exportNote,
}: {
  title: string;
  aspect: Aspect;
  lengthText: string;
  /** The Video settings are showing (the chip is "pressed"). */
  settingsOpen: boolean;
  onSettings: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Leaves the editor (the host decides what happens next). */
  onClose: () => void;
  canExport: boolean;
  onExport: () => void;
  /** "Undo trim clip 3" (the buttons' names say what they'd do). */
  undoLabel: string;
  redoLabel: string;
  /** While trimming Keep is the one filled button: Export steps aside. */
  exportHidden?: boolean;
  /** Why Export waits, shown beside it (new clips still being read). */
  exportNote?: string;
}): ReactElement {
  const undoKey = shortcutOf('undo');
  const redoKey = shortcutOf('redo');
  return (
    <header className={styles.bar}>
      <div className={styles.start}>
        <button
          type="button"
          className={styles.round}
          aria-label={strings.closeEditor}
          title={strings.closeEditor}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className={styles.middle}>
        <h1 className={styles.title}>{title}</h1>
        <button
          type="button"
          className={styles.chip}
          aria-label={t.settingsChip(t.settings.sizes[aspect], lengthText)}
          aria-expanded={settingsOpen}
          onClick={onSettings}
        >
          <AspectIcon aspect={aspect} />
          <span>
            {aspect} · {lengthText}
          </span>
          <Icon name="down" size={16} />
        </button>
      </div>
      <div className={styles.end}>
        <button
          type="button"
          className={styles.round}
          aria-label={undoLabel}
          aria-keyshortcuts={undoKey}
          title={`${undoLabel} (${shortcutLabel(undoKey)})`}
          disabled={!canUndo}
          onClick={onUndo}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className={styles.round}
          aria-label={redoLabel}
          aria-keyshortcuts={redoKey}
          title={`${redoLabel} (${shortcutLabel(redoKey)})`}
          disabled={!canRedo}
          onClick={onRedo}
        >
          <Icon name="redo" />
        </button>
        <span className={styles.divider} aria-hidden="true" />
        {exportHidden || !exportNote ? null : (
          <span className={styles.exportNote} role="status">
            {exportNote}
          </span>
        )}
        {exportHidden ? null : (
          <button
            type="button"
            className={styles.export}
            aria-keyshortcuts={shortcutOf('export')}
            disabled={!canExport}
            title={canExport ? undefined : exportNote ?? t.exportLater}
            onClick={onExport}
          >
            {t.export}
            <kbd aria-hidden="true">{shortcutLabel(shortcutOf('export'))}</kbd>
          </button>
        )}
      </div>
    </header>
  );
}

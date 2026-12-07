import type { ReactElement } from 'react';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { KEY_SHEET, shortcutOf } from './editorKeys';
import styles from './EditorDialogs.module.css';

const t = strings.edit;

/**
 * Keyboard shortcuts (design 05, state 7): ? or Help → Keyboard shortcuts.
 * Built from the same key list the editor and its menus use.
 */
export function ShortcutsDialog({
  onClose,
}: {
  onClose: () => void;
}): ReactElement {
  return (
    <Dialog
      title={t.keys.title}
      description={t.keys.subtitle}
      onClose={onClose}
      wide
    >
      <div className={styles.columns}>
        {KEY_SHEET.map(group => (
          <section key={group.group}>
            <h3 className={styles.group}>{t.keys.groups[group.group]}</h3>
            <dl className={styles.rows}>
              {group.rows.map(row => (
                <div key={row.label} className={styles.row}>
                  <dt>{t.keys.rows[row.label]}</dt>
                  <dd>
                    {row.keys.map(action => (
                      <kbd key={action}>
                        {shortcutLabel(shortcutOf(action))}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className={styles.actions}>
        <Button onClick={onClose}>{t.privacy.close}</Button>
      </div>
    </Dialog>
  );
}

/** Help → What stays on this computer. */
export function PrivacyDialog({
  onClose,
}: {
  onClose: () => void;
}): ReactElement {
  return (
    <Dialog title={t.privacy.title} onClose={onClose}>
      <ul className={styles.points}>
        {t.privacy.points.map(point => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <div className={styles.actions}>
        <Button variant="primary" onClick={onClose}>
          {t.privacy.close}
        </Button>
      </div>
    </Dialog>
  );
}

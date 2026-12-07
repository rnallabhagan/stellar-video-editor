import { useState, type ReactElement } from 'react';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import styles from './AccessBanner.module.css';

const t = strings.edit.access;

/**
 * "3 clips need their videos again" (design 05, state 9): the browser
 * keeps the files' handles between visits but asks before reading them.
 * Allow access asks once for all of them (it needs this click); Find
 * files… picks them again if they were moved. Nothing else is blocked.
 */
export function AccessBanner({
  missing,
  onAllow,
  onFind,
}: {
  missing: number;
  /** Resolves with how many still can't be read. */
  onAllow: () => Promise<number>;
  /** Find files…: pick moved videos again (opens the file picker). */
  onFind: () => void;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  const allow = (): void => {
    setAsking(true);
    onAllow()
      .then(setLeft, () => setLeft(missing))
      .finally(() => setAsking(false));
  };

  return (
    <div className={styles.banner} role="region" aria-labelledby="access-title">
      <Icon name="alert" className={styles.icon} />
      <div className={styles.text}>
        <p id="access-title" className={styles.title}>
          {t.title(missing)}
        </p>
        <p className={styles.body}>{left ? t.stillMissing(left) : t.body}</p>
      </div>
      <Button onClick={onFind}>{t.find}</Button>
      <Button variant="primary" onClick={allow} disabled={asking}>
        {asking ? t.asking : t.allow}
      </Button>
    </div>
  );
}

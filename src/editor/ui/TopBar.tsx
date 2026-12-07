import type { ReactElement } from 'react';
import { useViewActions } from '../app/view';
import { strings } from '../i18n/en';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import styles from './TopBar.module.css';

/** The bar at the top of a page that has no tools: Close. */
export function TopBar({
  onClose,
}: {
  /** Default: the user's Close (asks first when an edit would be lost). */
  onClose?: () => void;
}): ReactElement {
  const { requestClose } = useViewActions();
  return (
    <header className={styles.bar}>
      <div className={styles.start}>
        <IconButton
          label={strings.closeEditor}
          onClick={onClose ?? requestClose}
        >
          <Icon name="close" />
        </IconButton>
      </div>
    </header>
  );
}

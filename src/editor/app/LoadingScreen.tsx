import type { ReactElement } from 'react';
import { strings } from '../i18n/en';
import { TopBar } from '../ui/TopBar';
import styles from './LoadingScreen.module.css';

/** While the host's videos are read (its loaders, or URLs): which one, of how many. */
export function LoadingScreen({
  done,
  total,
}: {
  done: number;
  total: number;
}): ReactElement {
  return (
    <>
      <TopBar />
      <div className={styles.page} role="status" aria-live="polite">
        <span className={styles.spinner} aria-hidden="true" />
        <p>{strings.loadingVideos(done, total)}</p>
      </div>
    </>
  );
}

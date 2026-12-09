import { useEffect, useRef, type ReactElement } from 'react';
import { useStore } from 'zustand';
import { useView, useViewActions } from '../../app/view';
import { useServices } from '../../app/servicesContext';
import { makingError } from '../../host/errorCodes';
import { strings } from '../../i18n/en';
import { useWakeLock } from '../../platform/useWakeLock';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { UNSAVED_ID } from '../edit-video/useOpenEdit';
import styles from './MakingVideoScreen.module.css';

const t = strings.making;

/**
 * The run behind a new edit, while Edit video shows its clips loading:
 * keeps the screen awake, opens the edit as soon as it has clips (the
 * other videos keep being read into it), closes the editor when cancelled
 * before that, and stops the run when the editor goes away. Draws nothing.
 */
export function MakingRun(): null {
  const { go, close } = useViewActions();
  const { maker } = useServices();
  const making = useView().name === 'making';
  const status = useStore(maker, s => s.status);
  const shown = useStore(maker, s => s.shown);
  const projectId = useStore(maker, s => s.projectId);
  useWakeLock(status === 'reading' || status === 'finishing');

  // Where the run goes next: the edit, or out of the editor. Once the edit
  // shows, it has its own address (the unsaved one until it's saved).
  useEffect(() => {
    if (!making) return;
    if (status === 'made') {
      go({ name: 'edit', id: projectId ?? UNSAVED_ID }, { replace: true });
    } else if (shown && (status === 'reading' || status === 'finishing')) {
      go({ name: 'edit', id: UNSAVED_ID }, { replace: true });
    } else if (status === 'cancelled') {
      close({ reason: 'cancelled' });
    }
  }, [making, status, shown, projectId, go, close]);

  // Leaving any way (Close, the host unmounting) stops the run. React's dev
  // check mounts twice; a microtask lets the second mount keep it going.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) maker.getState().cancel();
      });
    };
  }, [maker]);

  return null;
}

/** No edit came out: the plain reason and the ways out. */
export function MakingFailed(): ReactElement | null {
  const { close } = useViewActions();
  const { maker, edit, mediaLibrary } = useServices();
  const making = useStore(maker);
  if (making.status !== 'failed') return null;

  const tryAgain = (): void => {
    const { clipOrder, mode } = edit.getState();
    const uris = making.uris;
    // From the click: the browser may ask to read the files again.
    void mediaLibrary
      .requestAccess(uris)
      .catch(() => uris)
      .then(() => maker.getState().start(uris, { mode, order: clipOrder }));
  };
  const leaveFailed = (): void =>
    close({ reason: 'failed', error: makingError(making) });
  return (
    <div className={styles.failedPage}>
      <section
        className={styles.failed}
        role="alert"
        aria-labelledby="making-failed"
      >
        <span className={styles.failedIcon}>
          <Icon name="alert" size={26} />
        </span>
        <h1 id="making-failed" className={styles.failedTitle}>
          {t.failedTitle}
        </h1>
        <p className={styles.failedText}>
          {making.failure === 'noMoments'
            ? t.noMoments
            : t.noneReadable(making.uris.length)}
        </p>
        <p className={styles.failedText}>{t.nothingChanged}</p>
        <div className={styles.failedActions}>
          {making.failure === 'noneReadable' ? (
            <>
              <Button variant="primary" onClick={tryAgain}>
                {t.tryAgain}
              </Button>
              <Button onClick={leaveFailed}>{strings.closeEditor}</Button>
            </>
          ) : (
            // Nothing worth keeping: the same clips would fail again.
            <Button variant="primary" onClick={leaveFailed}>
              {strings.closeEditor}
            </Button>
          )}
        </div>
        {making.lastErrorCode && making.failure === 'noneReadable' ? (
          <p className={styles.code}>{making.lastErrorCode}</p>
        ) : null}
      </section>
    </div>
  );
}

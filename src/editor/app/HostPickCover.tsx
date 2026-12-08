import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { strings } from '../i18n/en';
import { deepActiveElement } from '../platform/activeElement';
import { Button } from '../ui/Button';
import { useKeyTarget } from './frame';
import { useServices } from './servicesContext';
import styles from './HostPickCover.module.css';

/**
 * While the host's picker is open (Add clips, music from the host), the
 * editor steps aside: it's dimmed and inert (no clicks, keys or
 * shortcuts) and offers Cancel. Then, while the picked videos are read
 * and attached, it stays covered with their progress (Adding 3 clips…,
 * 1 of 3), so nothing changes the edit under them. Focus comes back to
 * the editor when it's free again.
 */
export function HostPickCover({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const { hostPick } = useServices();
  const active = useStore(hostPick, s => s.active);
  const cancel = useStore(hostPick, s => s.cancel);
  const adding = useStore(hostPick, s => s.adding);
  const keys = useKeyTarget();
  const wasActive = useRef(false);
  const covered = active !== null || adding !== null;

  useEffect(() => {
    if (covered) {
      wasActive.current = true;
      // Focus inside the editor moves to its frame (not inert), so Escape
      // still cancels. A picker that already took focus keeps it.
      const focused = deepActiveElement();
      if (
        focused instanceof HTMLElement &&
        keys instanceof HTMLElement &&
        focused !== keys &&
        keys.contains(focused)
      ) {
        keys.focus({ preventScroll: true });
      }
    } else if (wasActive.current) {
      wasActive.current = false;
      if (keys instanceof HTMLElement) keys.focus({ preventScroll: true });
    }
  }, [covered, keys]);

  // The frame stays focusable (it's outside the inert part): no shortcut
  // runs while covered, and Escape cancels the picker. Capture listeners
  // on the frame run before the shortcuts' own.
  useEffect(() => {
    if (!covered) return;
    const picking = active !== null;
    const block = (event: Event): void => {
      if (picking && event instanceof KeyboardEvent && event.key === 'Escape') {
        cancel();
      }
      event.stopImmediatePropagation();
    };
    keys.addEventListener('keydown', block, true);
    return () => keys.removeEventListener('keydown', block, true);
  }, [covered, active, cancel, keys]);

  return (
    <>
      <div className={styles.under} inert={covered}>
        {children}
      </div>
      {adding && !active ? (
        <div className={styles.cover} aria-busy="true">
          <span className={styles.spinner} aria-hidden="true" />
          <p className={styles.title} role="status">
            {strings.edit.adding.busy(adding.total)}
          </p>
          <div
            className={styles.bar}
            role="progressbar"
            aria-label={strings.edit.adding.progressLabel}
            aria-valuemin={0}
            aria-valuemax={adding.total}
            aria-valuenow={adding.done}
            aria-valuetext={strings.edit.adding.progress(
              adding.done,
              adding.total,
            )}
          >
            <span
              style={{
                width: `${Math.round((adding.done / adding.total) * 100)}%`,
              }}
            />
          </div>
          <p className={styles.text}>
            {strings.edit.adding.progress(adding.done, adding.total)}
          </p>
        </div>
      ) : null}
      {active ? (
        <div className={styles.cover} role="status">
          <p className={styles.text}>
            {active === 'video'
              ? strings.hostPick.video
              : strings.hostPick.audio}
          </p>
          <Button onClick={cancel}>{strings.hostPick.cancel}</Button>
        </div>
      ) : null}
    </>
  );
}

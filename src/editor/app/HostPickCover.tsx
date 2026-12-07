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
 * shortcuts) and offers Cancel. Focus comes back to the editor when the
 * picker settles.
 */
export function HostPickCover({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const { hostPick } = useServices();
  const active = useStore(hostPick, s => s.active);
  const cancel = useStore(hostPick, s => s.cancel);
  const keys = useKeyTarget();
  const wasActive = useRef(false);

  useEffect(() => {
    if (active) {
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
  }, [active, keys]);

  // The frame stays focusable (it's outside the inert part): no shortcut
  // runs while the picker is open, and Escape cancels. Capture listeners
  // on the frame run before the shortcuts' own.
  useEffect(() => {
    if (!active) return;
    const block = (event: Event): void => {
      if (event instanceof KeyboardEvent && event.key === 'Escape') cancel();
      event.stopImmediatePropagation();
    };
    keys.addEventListener('keydown', block, true);
    return () => keys.removeEventListener('keydown', block, true);
  }, [active, cancel, keys]);

  return (
    <>
      <div className={styles.under} inert={active !== null}>
        {children}
      </div>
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

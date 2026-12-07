import { useEffect } from 'react';

type WakeLockSentinelLike = { release: () => Promise<void> };
type WakeLockLike = {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
};

/**
 * Keeps the screen on while `active` (Screen Wake Lock; design 03: while a
 * video is being made). Browsers drop the lock when the tab is hidden, so
 * it is asked for again when the tab comes back. Silently does nothing
 * where the browser has no wake lock.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike })
      .wakeLock;
    if (!active || !wakeLock) return;
    let lock: WakeLockSentinelLike | null = null;
    let stopped = false;
    const take = (): void => {
      if (document.visibilityState !== 'visible') return;
      wakeLock.request('screen').then(
        sentinel => {
          if (stopped) void sentinel.release().catch(() => undefined);
          else lock = sentinel;
        },
        () => undefined, // refused (battery saver, policy): carry on
      );
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

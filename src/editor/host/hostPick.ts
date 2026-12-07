import { createStore, type StoreApi } from 'zustand/vanilla';

/** What the host is picking for the editor. */
export type HostPickKind = 'video' | 'audio';

export type HostPickState = {
  /** The host's picker is open (its promise is pending), or null. */
  active: HostPickKind | null;
  /** Stops waiting for the host's picker: its signal aborts, a late answer is ignored. */
  cancel: () => void;
};

export type HostPickStoreApi = StoreApi<HostPickState>;

export function createHostPick(): HostPickStoreApi {
  return createStore<HostPickState>()(() => ({
    active: null,
    cancel: () => undefined,
  }));
}

/**
 * Runs one host pick: while [pick] runs the editor shows it's waiting
 * (and steps aside); Cancel, or [outer] aborting (the editor closing),
 * aborts its signal and the result is dropped (null).
 */
export async function runHostPick<T>(
  store: HostPickStoreApi,
  kind: HostPickKind,
  outer: AbortSignal,
  pick: (signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  if (outer.aborted || store.getState().active) return null;
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  outer.addEventListener('abort', stop, { once: true });
  store.setState({ active: kind, cancel: stop });
  try {
    const result = await new Promise<T | null>((resolve, reject) => {
      controller.signal.addEventListener('abort', () => resolve(null), {
        once: true,
      });
      pick(controller.signal).then(resolve, reject);
    });
    return controller.signal.aborted ? null : result;
  } catch (error) {
    if (controller.signal.aborted) return null;
    throw error;
  } finally {
    outer.removeEventListener('abort', stop);
    store.setState({ active: null, cancel: () => undefined });
  }
}

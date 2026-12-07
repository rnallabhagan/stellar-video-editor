/**
 * Which screen the editor shows. The editor lives inside a host app, so it
 * never reads or changes the page's URL: the view is plain state.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EditorError } from '../../errors';

export type EditorView =
  /** Reading the host's videos (a loader or a URL takes a while). */
  | { name: 'loading'; done: number; total: number }
  | { name: 'making' }
  | { name: 'edit'; id: string }
  /** Edit video with the Speed tool open on a clip. */
  | { name: 'speed'; id: string }
  /** Best parts, with one clip picked (or the first). */
  | { name: 'bestParts'; id: string; clipId: string | null };

/** Why the editor closed: the user left, cancelled making, it failed, or the video was handed over. */
export type CloseReason = 'user' | 'cancelled' | 'failed' | 'exported';
export type CloseEvent = { reason: CloseReason; error?: EditorError };

export type ViewState = {
  view: EditorView;
  /** Earlier views, for `back`. */
  past: EditorView[];
  /** "Discard this edit?" is open; answering resolves the close request. */
  discardAsk: ((discard: boolean) => void) | null;
  /**
   * The host called export(): Edit video opens Export as soon as it can
   * (the edit is made and its preview ready), then clears this.
   */
  exportAsked: boolean;
  go: (view: EditorView, options?: { replace?: boolean }) => void;
  /** The previous view, or Edit video when there is none. */
  back: () => void;
};

export type ViewStoreApi = StoreApi<ViewState>;

export function createViewStore(initial: EditorView): ViewStoreApi {
  return createStore<ViewState>()((set, get) => ({
    view: initial,
    past: [],
    discardAsk: null,
    exportAsked: false,
    go: (view, options = {}) =>
      set(state => ({
        view,
        past: options.replace ? state.past : [...state.past, state.view],
      })),
    back: () => {
      const { past, view } = get();
      const previous = past.at(-1);
      if (previous) set({ view: previous, past: past.slice(0, -1) });
      else if (view.name === 'speed' || view.name === 'bestParts') {
        set({ view: { name: 'edit', id: view.id } });
      }
    },
  }));
}

/** An edit is on screen: closing would lose it, so the user is asked first. */
export function hasEdit(view: EditorView): boolean {
  return view.name !== 'loading' && view.name !== 'making';
}

/**
 * Asks to close: with an edit on screen, "Discard this edit?" first.
 * Resolves true when the editor may close (the host is then told).
 */
export function requestClose(
  store: ViewStoreApi,
  close: (event: CloseEvent) => void,
): Promise<boolean> {
  const { view, discardAsk } = store.getState();
  if (!hasEdit(view)) {
    close({ reason: 'cancelled' });
    return Promise.resolve(true);
  }
  if (discardAsk) return Promise.resolve(false); // already asking
  return new Promise(resolve => {
    store.setState({
      discardAsk: discard => {
        store.setState({ discardAsk: null });
        if (discard) close({ reason: 'user' });
        resolve(discard);
      },
    });
  });
}

type Shell = {
  store: ViewStoreApi;
  /** Tells the host the editor is done; the host unmounts it. */
  close: (event: CloseEvent) => void;
};

const ShellContext = createContext<Shell | null>(null);

export function ViewProvider({
  store,
  onClose,
  children,
}: {
  store: ViewStoreApi;
  onClose: (event: CloseEvent) => void;
  children: ReactNode;
}): ReactElement {
  const shell = useMemo(() => ({ store, close: onClose }), [store, onClose]);
  return (
    <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
  );
}

function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('useView must be used inside <ViewProvider>.');
  return shell;
}

/** The view being shown. */
export function useView(): EditorView {
  return useStore(useShell().store, s => s.view);
}

/** The open "Discard this edit?" question, if any. */
export function useDiscardAsk(): ViewState['discardAsk'] {
  return useStore(useShell().store, s => s.discardAsk);
}

/** Whether the host asked to export, and how to mark the request served. */
export function useExportAsked(): [asked: boolean, served: () => void] {
  const { store } = useShell();
  const asked = useStore(store, s => s.exportAsked);
  const served = useCallback(
    () => store.setState({ exportAsked: false }),
    [store],
  );
  return [asked, served];
}

/** Moving between views, and closing the editor. */
export function useViewActions(): Pick<ViewState, 'go' | 'back'> & {
  /** Closes now, telling the host why (making failed, video handed over…). */
  close: Shell['close'];
  /** The user's Close: asks first when an edit would be lost. */
  requestClose: () => void;
} {
  const { store, close } = useShell();
  return useMemo(() => {
    const { go, back } = store.getState();
    return {
      go,
      back,
      close,
      requestClose: () => void requestClose(store, close),
    };
  }, [store, close]);
}

/** The edit's id in views that show one. */
export function editIdOf(view: EditorView): string | undefined {
  return hasEdit(view) && 'id' in view ? view.id : undefined;
}

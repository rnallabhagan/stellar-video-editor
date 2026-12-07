/**
 * The editor's frame: the element its styles hang on (theme, fonts), the
 * layer that menus open in, and where keyboard shortcuts are heard. All of
 * it inside the editor's own element, never the host page's body or window.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useTheme } from '../theme/themeContext';

type Frame = {
  /** Menus and popovers render here (inside the editor's shadow root). */
  layer: HTMLElement;
  /** Keyboard shortcuts listen here: keys reach it while focus is in the editor. */
  keys: HTMLElement;
};

const FrameContext = createContext<Frame | null>(null);

export function EditorFrame({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const { mode } = useTheme();
  const [app, setApp] = useState<HTMLDivElement | null>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const frame = useMemo<Frame | null>(
    () => (app && layer ? { layer, keys: app } : null),
    [app, layer],
  );

  // Focus starts in the editor, so its shortcuts work at once.
  useEffect(() => app?.focus({ preventScroll: true }), [app]);

  return (
    <div ref={setApp} className="stellar-app" data-theme={mode} tabIndex={-1}>
      {frame ? (
        <FrameContext.Provider value={frame}>{children}</FrameContext.Provider>
      ) : null}
      <div ref={setLayer} className="stellar-layer" />
    </div>
  );
}

/** Where menus render: the editor's layer, or the page's body outside a frame (tests). */
export function useLayer(): HTMLElement {
  return useContext(FrameContext)?.layer ?? document.body;
}

/** Where key listeners go: the editor's frame, or the window outside a frame (tests). */
export function useKeyTarget(): HTMLElement | Window {
  return useContext(FrameContext)?.keys ?? window;
}

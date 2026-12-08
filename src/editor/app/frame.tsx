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

/**
 * The editor is narrower than this (px): phone layout. Matches the
 * `@container (max-width: 719px)` rules in the screens' styles.
 */
export const PHONE_MAX_WIDTH = 719;

const PhoneContext = createContext(false);

/** True when [width] gets the phone layout. */
export const isPhoneWidth = (width: number): boolean =>
  width > 0 && width <= PHONE_MAX_WIDTH;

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

  // The editor's own width (it may sit in part of the host's page), not
  // the window's, decides the phone layout.
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (!app) return;
    const measure = (): void =>
      setPhone(isPhoneWidth(app.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(app);
    return () => observer.disconnect();
  }, [app]);

  return (
    <div ref={setApp} className="stellar-app" data-theme={mode} tabIndex={-1}>
      {frame ? (
        <FrameContext.Provider value={frame}>
          <PhoneContext.Provider value={phone}>
            {children}
          </PhoneContext.Provider>
        </FrameContext.Provider>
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

/**
 * The editor is phone-sized (narrower than 720 px): screens show their
 * touch layout. False outside a frame (tests) unless a test provides it.
 */
export function usePhone(): boolean {
  return useContext(PhoneContext);
}

/** For tests: renders [children] as if the editor were phone-sized. */
export function PhoneFrame({
  phone = true,
  children,
}: {
  phone?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <PhoneContext.Provider value={phone}>{children}</PhoneContext.Provider>
  );
}

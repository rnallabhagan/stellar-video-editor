/**
 * Temporary in-memory stand-in for the few react-router APIs the copied
 * screens use. Never touches the browser's URL or history. Replaced by
 * view state when the screens stop using paths.
 */
import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';

export type NavLocation = { pathname: string; state: unknown };
export type NavigateOptions = { replace?: boolean; state?: unknown };
export type NavigateFunction = (
  to: string | number,
  options?: NavigateOptions,
) => void;

/** The editor's paths, most specific first. */
export const EDITOR_PATHS = [
  '/new/making',
  '/edit/:id/best-parts',
  '/edit/:id/speed',
  '/edit/:id',
] as const;

export interface MemoryNavigator {
  readonly state: { readonly location: NavLocation };
  navigate: NavigateFunction;
  subscribe(listener: () => void): () => void;
}

export function createMemoryNavigator(initialPath: string): MemoryNavigator {
  const entries: NavLocation[] = [{ pathname: initialPath, state: null }];
  let index = 0;
  let state = { location: entries[0] };
  const listeners = new Set<() => void>();
  const changed = (): void => {
    state = { location: entries[index] };
    listeners.forEach(listener => listener());
  };
  return {
    get state() {
      return state;
    },
    navigate(to, options = {}) {
      if (typeof to === 'number') {
        const next = Math.min(Math.max(index + to, 0), entries.length - 1);
        if (next === index) return;
        index = next;
      } else {
        const entry = { pathname: to, state: options.state ?? null };
        if (options.replace) {
          entries[index] = entry;
        } else {
          entries.splice(index + 1, entries.length, entry);
          index += 1;
        }
      }
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type PathMatch = { params: Record<string, string> };

/** Matches `/edit/:id` style patterns (whole path). */
export function matchPath(pattern: string, pathname: string): PathMatch | null {
  const want = pattern.split('/').filter(Boolean);
  const have = pathname.split('/').filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i += 1) {
    if (want[i].startsWith(':')) params[want[i].slice(1)] = have[i];
    else if (want[i] !== have[i]) return null;
  }
  return { params };
}

const NavigatorContext = createContext<MemoryNavigator | null>(null);

export function NavigatorProvider({
  navigator,
  children,
}: {
  navigator: MemoryNavigator;
  children: ReactNode;
}): ReactElement {
  return (
    <NavigatorContext.Provider value={navigator}>
      {children}
    </NavigatorContext.Provider>
  );
}

function useNavigator(): MemoryNavigator {
  const navigator = useContext(NavigatorContext);
  if (!navigator) throw new Error('Needs a <NavigatorProvider>.');
  return navigator;
}

export function useLocation(): NavLocation {
  const navigator = useNavigator();
  return useSyncExternalStore(
    navigator.subscribe,
    () => navigator.state.location,
  );
}

export function useNavigate(): NavigateFunction {
  return useNavigator().navigate;
}

export function useMatch(pattern: string): PathMatch | null {
  const { pathname } = useLocation();
  return useMemo(() => matchPath(pattern, pathname), [pattern, pathname]);
}

export function useParams(): Record<string, string | undefined> {
  const { pathname } = useLocation();
  return useMemo(() => {
    for (const pattern of EDITOR_PATHS) {
      const match = matchPath(pattern, pathname);
      if (match) return match.params;
    }
    return {};
  }, [pathname]);
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  to: string;
};

/** A link that moves inside the editor; the page's URL never changes. */
export function Link({ to, onClick, ...rest }: LinkProps): ReactElement {
  const navigate = useNavigate();
  return (
    <a
      {...rest}
      href={to}
      onClick={event => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        navigate(to);
      }}
    />
  );
}

/**
 * Keyboard shortcuts as written in the keyboard map: Mac shows ⌘ ⌥ ⇧;
 * Windows and Linux use Ctrl, Alt, Shift (web design doc).
 * A shortcut is written like "mod+O" or "mod+shift+Z".
 */

export function isMac(platform: string = navigatorPlatform()): boolean {
  return /mac|iphone|ipad/i.test(platform);
}

function navigatorPlatform(): string {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  return nav.userAgentData?.platform ?? nav.platform ?? '';
}

const MAC_KEYS: Record<string, string> = { mod: '⌘', alt: '⌥', shift: '⇧' };
const PC_KEYS: Record<string, string> = {
  mod: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
};

/** Keys written as words in shortcuts ("shift+arrowleft"), as shown. */
const KEY_GLYPHS: Record<string, string> = {
  space: 'Space',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  escape: 'Esc',
  backspace: '⌫',
  delete: 'Del',
  home: 'Home',
  end: 'End',
};

/** aria-keyshortcuts names (the `KeyboardEvent.key` values). */
const ARIA_KEYS: Record<string, string> = {
  space: 'Space',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  escape: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  home: 'Home',
  end: 'End',
};

/** A key that is a symbol ("?", "=", "-"), not a letter or a named key. */
const SYMBOL = /^[^a-z0-9 ]$/;

/** What `KeyboardEvent.key` is for a key written as a word. */
const EVENT_KEYS: Record<string, string> = { space: ' ' };

/** "mod+O" → "⌘O" on a Mac, "Ctrl O" elsewhere; "shift+arrowleft" → "⇧←". */
export function shortcutLabel(shortcut: string, mac = isMac()): string {
  const names = mac ? MAC_KEYS : PC_KEYS;
  const keys = shortcut
    .split('+')
    .map(key => names[key] ?? KEY_GLYPHS[key] ?? key.toUpperCase());
  return keys.join(mac ? '' : ' ');
}

/** "mod+O" → "Meta+O" / "Control+O", for aria-keyshortcuts. */
export function ariaShortcut(shortcut: string, mac = isMac()): string {
  const names: Record<string, string> = {
    mod: mac ? 'Meta' : 'Control',
    alt: 'Alt',
    shift: 'Shift',
  };
  return shortcut
    .split('+')
    .map(key => names[key] ?? ARIA_KEYS[key] ?? key.toUpperCase())
    .join('+');
}

/** True when a key event is exactly this shortcut. */
export function matchesShortcut(
  event: Pick<
    KeyboardEvent,
    'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
  >,
  shortcut: string,
  mac = isMac(),
): boolean {
  const parts = shortcut.toLowerCase().split('+');
  const named = parts[parts.length - 1];
  const key = EVENT_KEYS[named] ?? named;
  const mod = parts.includes('mod');
  return (
    event.key.toLowerCase() === key &&
    (mac ? event.metaKey : event.ctrlKey) === mod &&
    (mac ? !event.ctrlKey : !event.metaKey) &&
    event.altKey === parts.includes('alt') &&
    // "?" needs Shift on most keyboards: a symbol is matched as typed.
    (SYMBOL.test(key) || event.shiftKey === parts.includes('shift'))
  );
}

/** "Keys never fire while typing in a field" (keyboard map). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  );
}

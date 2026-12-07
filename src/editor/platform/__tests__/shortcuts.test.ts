import {
  ariaShortcut,
  isMac,
  isTypingTarget,
  matchesShortcut,
  shortcutLabel,
} from '../shortcuts';

const key = (
  k: string,
  mods: Partial<
    Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>
  > = {},
): Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
> => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('shortcuts', () => {
  it('knows a Mac', () => {
    expect(isMac('MacIntel')).toBe(true);
    expect(isMac('macOS')).toBe(true);
    expect(isMac('Win32')).toBe(false);
    expect(isMac('Linux x86_64')).toBe(false);
  });

  it('writes shortcuts the way each computer does', () => {
    expect(shortcutLabel('mod+O', true)).toBe('⌘O');
    expect(shortcutLabel('mod+shift+z', true)).toBe('⌘⇧Z');
    expect(shortcutLabel('mod+O', false)).toBe('Ctrl O');
    expect(ariaShortcut('mod+O', true)).toBe('Meta+O');
    expect(ariaShortcut('mod+O', false)).toBe('Control+O');
    expect(shortcutLabel('shift+mod+z', true)).toBe('⇧⌘Z');
    expect(shortcutLabel('shift+arrowleft', true)).toBe('⇧←');
    expect(shortcutLabel('space', false)).toBe('Space');
    expect(shortcutLabel('backspace', true)).toBe('⌫');
    expect(shortcutLabel('alt+arrowleft', true)).toBe('⌥←');
    expect(ariaShortcut('backspace', true)).toBe('Backspace');
  });

  it('matches a symbol however it is typed (? needs Shift)', () => {
    expect(matchesShortcut(key('?', { shiftKey: true }), '?', true)).toBe(true);
    expect(matchesShortcut(key('=', { metaKey: true }), 'mod+=', true)).toBe(
      true,
    );
    expect(matchesShortcut(key('?', { metaKey: true }), '?', true)).toBe(false);
  });

  it('matches Space and the arrow keys', () => {
    expect(matchesShortcut(key(' '), 'space', true)).toBe(true);
    expect(matchesShortcut(key('ArrowLeft'), 'arrowleft', true)).toBe(true);
    expect(
      matchesShortcut(key('ArrowLeft', { shiftKey: true }), 'arrowleft', true),
    ).toBe(false);
    expect(
      matchesShortcut(
        key('ArrowLeft', { shiftKey: true }),
        'shift+arrowleft',
        true,
      ),
    ).toBe(true);
  });

  it('matches only the exact keys', () => {
    expect(matchesShortcut(key('o', { metaKey: true }), 'mod+O', true)).toBe(
      true,
    );
    expect(matchesShortcut(key('o', { ctrlKey: true }), 'mod+O', false)).toBe(
      true,
    );
    expect(matchesShortcut(key('o', { ctrlKey: true }), 'mod+O', true)).toBe(
      false,
    );
    expect(
      matchesShortcut(
        key('o', { metaKey: true, shiftKey: true }),
        'mod+O',
        true,
      ),
    ).toBe(false);
    expect(matchesShortcut(key('o'), 'mod+O', true)).toBe(false);
  });

  it('ignores keys typed into fields', () => {
    expect(isTypingTarget(document.createElement('input'))).toBe(true);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

import { matchesShortcut } from '../../platform/shortcuts';

/** What a key does in Edit video. */
export type EditorAction =
  | 'playPause'
  | 'shuttleBack'
  | 'shuttleStop'
  | 'shuttleForward'
  | 'frameBack'
  | 'frameForward'
  | 'secondBack'
  | 'secondForward'
  | 'prevCut'
  | 'nextCut'
  | 'toStart'
  | 'toEnd'
  | 'undo'
  | 'redo'
  | 'split'
  | 'duplicate'
  | 'delete'
  | 'deleteForward'
  | 'moveLeft'
  | 'moveRight'
  | 'deselect'
  | 'trim'
  | 'bestPart'
  | 'export'
  | 'addClips'
  | 'newEdit'
  | 'zoomIn'
  | 'zoomOut'
  | 'fit'
  | 'fullscreen'
  | 'shortcuts';

export type EditorKey = { action: EditorAction; shortcut: string };

/**
 * Every key of Edit video in one list (design 05 `KEYS`): the key handler,
 * tooltips and, later, the menus and the shortcuts list all read it.
 */
export const EDITOR_KEYS: readonly EditorKey[] = [
  { action: 'playPause', shortcut: 'space' },
  { action: 'shuttleBack', shortcut: 'j' },
  { action: 'shuttleStop', shortcut: 'k' },
  { action: 'shuttleForward', shortcut: 'l' },
  { action: 'frameBack', shortcut: 'arrowleft' },
  { action: 'frameForward', shortcut: 'arrowright' },
  { action: 'secondBack', shortcut: 'shift+arrowleft' },
  { action: 'secondForward', shortcut: 'shift+arrowright' },
  { action: 'prevCut', shortcut: 'arrowup' },
  { action: 'nextCut', shortcut: 'arrowdown' },
  { action: 'toStart', shortcut: 'home' },
  { action: 'toEnd', shortcut: 'end' },
  { action: 'undo', shortcut: 'mod+z' },
  { action: 'redo', shortcut: 'shift+mod+z' },
  { action: 'split', shortcut: 's' },
  { action: 'duplicate', shortcut: 'mod+d' },
  { action: 'delete', shortcut: 'backspace' },
  { action: 'deleteForward', shortcut: 'delete' },
  { action: 'moveLeft', shortcut: 'alt+arrowleft' },
  { action: 'moveRight', shortcut: 'alt+arrowright' },
  { action: 'deselect', shortcut: 'escape' },
  { action: 'trim', shortcut: 't' },
  { action: 'bestPart', shortcut: 'b' },
  { action: 'export', shortcut: 'mod+e' },
  { action: 'addClips', shortcut: 'mod+o' },
  { action: 'newEdit', shortcut: 'mod+n' },
  { action: 'zoomIn', shortcut: 'mod+=' },
  { action: 'zoomOut', shortcut: 'mod+-' },
  { action: 'fit', shortcut: 'shift+z' },
  { action: 'fullscreen', shortcut: 'f' },
  { action: 'shortcuts', shortcut: '?' },
];

/** The keyboard shortcuts sheet (design 05 state 7): three columns of rows. */
export type KeyRow = { label: EditorAction; keys: readonly EditorAction[] };
export const KEY_SHEET: readonly {
  group: 'playback' | 'edit' | 'app';
  rows: readonly KeyRow[];
}[] = [
  {
    group: 'playback',
    rows: [
      { label: 'playPause', keys: ['playPause'] },
      { label: 'shuttleBack', keys: ['shuttleBack'] },
      { label: 'shuttleStop', keys: ['shuttleStop'] },
      { label: 'shuttleForward', keys: ['shuttleForward'] },
      { label: 'frameBack', keys: ['frameBack', 'frameForward'] },
      { label: 'secondBack', keys: ['secondBack', 'secondForward'] },
      { label: 'prevCut', keys: ['prevCut', 'nextCut'] },
      { label: 'toStart', keys: ['toStart', 'toEnd'] },
    ],
  },
  {
    group: 'edit',
    rows: [
      { label: 'undo', keys: ['undo'] },
      { label: 'redo', keys: ['redo'] },
      { label: 'split', keys: ['split'] },
      { label: 'trim', keys: ['trim'] },
      { label: 'bestPart', keys: ['bestPart'] },
      { label: 'duplicate', keys: ['duplicate'] },
      { label: 'delete', keys: ['delete'] },
      { label: 'moveLeft', keys: ['moveLeft', 'moveRight'] },
    ],
  },
  {
    group: 'app',
    rows: [
      { label: 'export', keys: ['export'] },
      { label: 'addClips', keys: ['addClips'] },
      { label: 'zoomIn', keys: ['zoomIn', 'zoomOut'] },
      { label: 'fit', keys: ['fit'] },
      { label: 'fullscreen', keys: ['fullscreen'] },
      { label: 'deselect', keys: ['deselect'] },
      { label: 'shortcuts', keys: ['shortcuts'] },
    ],
  },
];

export function shortcutOf(action: EditorAction): string {
  return EDITOR_KEYS.find(k => k.action === action)?.shortcut ?? '';
}

type KeyEventLike = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

/** The action for a key press, if it is one of the editor's. */
export function actionFor(
  event: KeyEventLike,
  mac?: boolean,
): EditorAction | null {
  return (
    EDITOR_KEYS.find(k => matchesShortcut(event, k.shortcut, mac))?.action ??
    null
  );
}

/** Controls where Space is the control's own key (it toggles or picks). */
const SPACE_ROLES =
  '[role="radio"],[role="checkbox"],[role="switch"],[role="option"],' +
  '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],' +
  '[role="tab"],[role="slider"],input,select,textarea';

/** Places where the arrow keys move inside the control. */
const ARROW_ROLES =
  '[role="radiogroup"],[role="slider"],[role="separator"],[role="listbox"],' +
  '[role="menu"],[role="menubar"],[role="tablist"],input,select,textarea';

/**
 * Whether the focused element needs this key itself, so the editor leaves
 * it alone: typing, arrows inside a choice or a slider, Space on a switch.
 * On a plain button Space plays, as in other editors (Enter still presses it).
 */
export function keyBelongsToTarget(
  target: EventTarget | null,
  event: KeyEventLike,
): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target.closest('input,textarea,select,[contenteditable="true"]')) {
    return true;
  }
  if (event.key === ' ') return target.closest(SPACE_ROLES) !== null;
  if (event.key.startsWith('Arrow')) {
    return target.closest(ARROW_ROLES) !== null;
  }
  return false;
}

import type { TimelineClip } from 'stellar-core/types/timeline';
import {
  actionFor,
  EDITOR_KEYS,
  keyBelongsToTarget,
  shortcutOf,
} from '../editorKeys';
import { clipIndexAt, clockText, cutFrom, cutTimes } from '../editTime';
import {
  LANE_INSET,
  contentWidth,
  dropSlot,
  fitZoom,
  indexForSlot,
  followScroll,
  rulerMarks,
  rulerStep,
  scrollKeeping,
  secAt,
  xOf,
  ZOOM,
} from '../timelineLayout';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

const clip = (inSec: number, outSec: number, speed?: number): TimelineClip =>
  ({
    id: `${inSec}`,
    uri: 'media:1',
    inSec,
    outSec,
    reasons: [],
    score: 0,
    ...(speed ? { speed } : {}),
  } as TimelineClip);

describe('editor keys', () => {
  it('finds the action for a key, modifiers exact', () => {
    expect(actionFor(key(' '), true)).toBe('playPause');
    expect(actionFor(key('l'), true)).toBe('shuttleForward');
    expect(actionFor(key('ArrowLeft'), true)).toBe('frameBack');
    expect(actionFor(key('ArrowLeft', { shiftKey: true }), true)).toBe(
      'secondBack',
    );
    expect(actionFor(key('z', { metaKey: true }), true)).toBe('undo');
    expect(actionFor(key('Z', { metaKey: true, shiftKey: true }), true)).toBe(
      'redo',
    );
    expect(actionFor(key('z', { ctrlKey: true }), false)).toBe('undo');
    expect(actionFor(key('x'), true)).toBeNull();
  });

  it('each action has one key', () => {
    const actions = EDITOR_KEYS.map(k => k.action);
    expect(new Set(actions).size).toBe(actions.length);
    expect(shortcutOf('playPause')).toBe('space');
  });

  it('leaves keys to the control that uses them', () => {
    document.body.innerHTML = `
      <button id="plain">Undo</button>
      <div role="radiogroup"><button id="radio" role="radio">9:16</button></div>
      <button id="switch" role="switch">Cut on the beat</button>
      <input id="field" />`;
    const el = (id: string) => document.getElementById(id);
    expect(keyBelongsToTarget(el('plain'), key(' '))).toBe(false);
    expect(keyBelongsToTarget(el('plain'), key('ArrowLeft'))).toBe(false);
    expect(keyBelongsToTarget(el('radio'), key('ArrowLeft'))).toBe(true);
    expect(keyBelongsToTarget(el('radio'), key(' '))).toBe(true);
    expect(keyBelongsToTarget(el('switch'), key(' '))).toBe(true);
    expect(keyBelongsToTarget(el('field'), key('j'))).toBe(true);
    expect(keyBelongsToTarget(document.body, key(' '))).toBe(false);
  });
});

describe('edit time', () => {
  it('writes the time like the design', () => {
    expect(clockText(5.62)).toBe('0:05.6');
    expect(clockText(30)).toBe('0:30.0');
    expect(clockText(75.25)).toBe('1:15.3');
    expect(clockText(59.97)).toBe('1:00.0');
    expect(clockText(-1)).toBe('0:00.0');
  });

  it('lists the cuts in edit time (a 2× clip counts half)', () => {
    expect(cutTimes([clip(0, 2), clip(5, 9, 2), clip(1, 4)])).toEqual([
      0, 2, 4, 7,
    ]);
  });

  it('↑ / ↓ go to the cut before / after', () => {
    const cuts = [0, 2, 4, 7];
    expect(cutFrom(cuts, 3, 1)).toBe(4);
    expect(cutFrom(cuts, 3, -1)).toBe(2);
    expect(cutFrom(cuts, 2, 1)).toBe(4); // already on a cut: the next one
    expect(cutFrom(cuts, 2, -1)).toBe(0);
    expect(cutFrom(cuts, 7, 1)).toBe(7); // at the end: stays
    expect(cutFrom(cuts, 0, -1)).toBe(0);
  });

  it('knows which clip is playing', () => {
    const cuts = [0, 2, 4, 7];
    expect(clipIndexAt(cuts, 0)).toBe(0);
    expect(clipIndexAt(cuts, 2)).toBe(1);
    expect(clipIndexAt(cuts, 6.9)).toBe(2);
    expect(clipIndexAt(cuts, 7)).toBe(2);
  });
});

describe('timeline layout', () => {
  it('turns time into x and back', () => {
    expect(xOf(0, 34)).toBe(LANE_INSET);
    expect(xOf(2, 34)).toBe(LANE_INSET + 68);
    expect(secAt(LANE_INSET + 68, 34, 30)).toBe(2);
    expect(secAt(0, 34, 30)).toBe(0); // left of 0 s
    expect(secAt(10_000, 34, 30)).toBe(30); // past the end
  });

  it('labels the ruler every 2 s at the start zoom (design: 0s 2s 4s …)', () => {
    expect(rulerStep(ZOOM.start)).toBe(2);
    expect(rulerStep(ZOOM.max)).toBe(1);
    expect(rulerStep(ZOOM.min)).toBe(10);
    expect(rulerMarks(5, 34).map(m => m.label)).toEqual(['0s', '2s', '4s']);
    expect(
      rulerMarks(120, 10)
        .map(m => m.label)
        .slice(-3),
    ).toEqual(['1:40', '1:50', '2:00']);
  });

  it('Fit shows the whole edit, within the zoom limits', () => {
    const fit = fitZoom(30, 1200);
    expect(contentWidth(30, fit)).toBeLessThanOrEqual(1200 + 1e-9);
    expect(fitZoom(600, 1200)).toBe(ZOOM.min);
    expect(fitZoom(2, 1200)).toBe(ZOOM.max);
  });

  it('zooming keeps the moment under the pointer still', () => {
    const scroll = scrollKeeping(10, 300, 60);
    expect(xOf(10, 60) - scroll).toBe(300);
    expect(scrollKeeping(1, 300, 34)).toBe(0); // can't scroll before 0
  });

  it('follows the playhead a page at a time', () => {
    expect(followScroll(500, 0, 800)).toBe(0); // in view
    expect(followScroll(790, 0, 800)).toBe(790 - 48);
    expect(followScroll(100, 400, 800)).toBe(100 - 48); // seeked back
  });
});

describe('dragging a clip', () => {
  const starts = [0, 2, 4, 7];
  it('lands in the gap nearest the pointer', () => {
    expect(dropSlot(starts, 0.5)).toBe(0);
    expect(dropSlot(starts, 1.5)).toBe(1);
    expect(dropSlot(starts, 5)).toBe(2);
    expect(dropSlot(starts, 6)).toBe(3);
    expect(dropSlot(starts, 99)).toBe(3);
  });

  it('turns a gap into the clip’s new place', () => {
    expect(indexForSlot(0, 3)).toBe(2); // to the end
    expect(indexForSlot(2, 0)).toBe(0); // to the start
    expect(indexForSlot(1, 1)).toBeNull(); // its own gaps: stays
    expect(indexForSlot(1, 2)).toBeNull();
  });
});

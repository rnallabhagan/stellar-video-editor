import { getTextStyle, TEXT_STYLES } from '../../catalog/text/styles';
import type { TextOverlay, Timeline } from '../../types/timeline';
import {
  addText,
  cleanText,
  DEFAULT_TEXT_SEC,
  dragTextTime,
  fitOverlays,
  onlyWordsChanged,
  MAX_TEXT_CHARS,
  MAX_TEXTS,
  MIN_TEXT_SEC,
  removeText,
  setTextEdge,
  textAlignOf,
  textMotionAt,
  letterPoseAt,
  isLetterMotion,
  LETTER_IN_SEC,
  LETTER_STAGGER_SEC,
  TEXT_MOTIONS,
  textColorOf,
  textsAt,
  textShowSec,
  textSizeOf,
  updateText,
} from '../text';
import { textOnFill } from '../../catalog/text/styles';

const marquee = getTextStyle('marquee');
const add = (
  overlays: TextOverlay[],
  atSec: number,
  editSec = 30,
  id = `t${overlays.length}`,
): TextOverlay[] => {
  const next = addText(overlays, {
    id,
    style: marquee,
    text: 'Coast weekend',
    atSec,
    editSec,
  });
  if (!next) throw new Error('not added');
  return next;
};

describe('text styles', () => {
  it('ships 6 styles with fonts we bundle and sane numbers', () => {
    expect(TEXT_STYLES.map(s => s.id)).toEqual([
      'marquee',
      'caption',
      'serif',
      'tag',
      'note',
      'card',
    ]);
    for (const s of TEXT_STYLES) {
      expect(s.font).toMatch(/^fonts\/[A-Za-z-]+\.ttf$/);
      expect(s.size).toBeGreaterThan(0.02);
      expect(s.size).toBeLessThan(0.2);
      expect(s.color).toMatch(/^#[0-9A-F]{6}$/);
      expect(s.inSec + s.outSec).toBeLessThanOrEqual(MIN_TEXT_SEC * 3);
    }
  });

  it('falls back to the default style for an unknown id', () => {
    expect(getTextStyle('nope').id).toBe('marquee');
  });
});

describe('addText', () => {
  it('adds at the playhead for the default length, at the style place', () => {
    const [t] = add([], 4);
    expect(t).toMatchObject({
      kind: 'text',
      startSec: 4,
      endSec: 4 + DEFAULT_TEXT_SEC,
      x: marquee.x,
      y: marquee.y,
      styleId: 'marquee',
    });
    expect(t.color).toBeUndefined();
  });

  it('stays inside the edit near its end and in short edits', () => {
    expect(add([], 29)[0]).toMatchObject({ startSec: 27, endSec: 30 });
    expect(add([], 1, 2)[0]).toMatchObject({ startSec: 0, endSec: 2 });
  });

  it('refuses past MAX_TEXTS', () => {
    let list: TextOverlay[] = [];
    for (let i = 0; i < MAX_TEXTS; i++) list = add(list, i);
    expect(
      addText(list, {
        id: 'x',
        style: marquee,
        text: 'x',
        atSec: 0,
        editSec: 30,
      }),
    ).toBeNull();
  });
});

describe('updateText', () => {
  it('clamps place and size, and leaves out style defaults', () => {
    const list = add([], 0);
    const [t] = updateText(list, 't0', {
      x: 1.4,
      y: -0.2,
      size: 3,
      color: '#ffffff',
      align: 'center',
    });
    expect(t.x).toBe(1);
    expect(t.y).toBe(0);
    expect(t.size).toBe(2);
    expect(t.color).toBeUndefined(); // the style's own white
    expect(t.align).toBeUndefined();
    expect(textSizeOf(t)).toBe(2);
    expect(textColorOf(t)).toBe('#FFFFFF');
  });

  it('keeps a real colour in capitals and drops a bad one', () => {
    const list = add([], 0);
    expect(updateText(list, 't0', { color: '#e8b96c' })[0].color).toBe(
      '#E8B96C',
    );
    expect(updateText(list, 't0', { color: 'red' })[0].color).toBeUndefined();
  });

  it('a new style brings its own colour and alignment, size stays', () => {
    let list = add([], 0);
    list = updateText(list, 't0', {
      color: '#F2A9BE',
      align: 'left',
      size: 1.5,
    });
    const [t] = updateText(list, 't0', { styleId: 'tag' });
    expect(t.color).toBeUndefined();
    expect(t.align).toBeUndefined();
    expect(textAlignOf(t)).toBe('left'); // tag's own
    expect(t.size).toBe(1.5);
  });

  it('limits text length and typed lines', () => {
    expect(cleanText('a\nb\nc\nd\ne')).toBe('a\nb\nc\nd');
    expect(cleanText('x'.repeat(500))).toHaveLength(MAX_TEXT_CHARS);
    expect(cleanText('one\r\ntwo')).toBe('one\ntwo');
  });

  it('only touches the text it names', () => {
    const list = add(add([], 0), 5);
    const next = updateText(list, 't1', { text: 'Day two' });
    expect(next[0]).toBe(list[0]);
    expect(next[1].text).toBe('Day two');
  });
});

describe('text times', () => {
  it('drags the start, end and whole range in 0.1 s steps inside the edit', () => {
    const list = add([], 10);
    expect(dragTextTime(list, 't0', 'start', -2.04, 30)[0]).toMatchObject({
      startSec: 8,
      endSec: 13,
    });
    expect(dragTextTime(list, 't0', 'end', 100, 30)[0].endSec).toBe(30);
    expect(dragTextTime(list, 't0', 'move', 100, 30)[0]).toMatchObject({
      startSec: 27,
      endSec: 30,
    });
    expect(dragTextTime(list, 't0', 'move', -100, 30)[0].startSec).toBe(0);
  });

  it('never gets shorter than MIN_TEXT_SEC', () => {
    const list = add([], 10);
    const [a] = dragTextTime(list, 't0', 'start', 5, 30);
    expect(a.endSec - a.startSec).toBeCloseTo(MIN_TEXT_SEC, 6);
    const [b] = dragTextTime(list, 't0', 'end', -5, 30);
    expect(b.endSec - b.startSec).toBeCloseTo(MIN_TEXT_SEC, 6);
  });

  it('sets an edge to the playhead', () => {
    const list = add([], 10);
    expect(setTextEdge(list, 't0', 'end', 15.5, 30)[0].endSec).toBe(15.5);
    expect(setTextEdge(list, 't0', 'start', 4, 30)[0].startSec).toBe(4);
  });

  it('removes', () => {
    expect(removeText(add(add([], 0), 3), 't0').map(t => t.id)).toEqual(['t1']);
  });

  it('finds the texts on screen, top first', () => {
    // Overlapping texts (added apart, then moved together).
    const [t0] = add([], 0);
    const list = [t0, { ...t0, id: 't1', startSec: 1, endSec: 4 }];
    expect(textsAt(list, 2).map(t => t.id)).toEqual(['t1', 't0']);
    expect(textsAt(list, 3.5).map(t => t.id)).toEqual(['t1']);
    expect(textsAt(list, 4)).toEqual([]);
  });

  it('shows a text once it is fully in', () => {
    const [t] = add([], 10);
    expect(textShowSec(t)).toBeCloseTo(10 + marquee.inSec + 0.1, 3);
  });
});

describe('fitOverlays', () => {
  it('keeps texts inside a shorter edit without losing any', () => {
    const list = add(add(add([], 0), 12), 27);
    const fitted = fitOverlays(list, 15);
    expect(fitted).toHaveLength(3);
    expect(fitted[0]).toBe(list[0]);
    expect(fitted[1]).toMatchObject({ startSec: 12, endSec: 15 });
    expect(fitted[2]).toMatchObject({ startSec: 12, endSec: 15 });
  });

  it('shrinks text longer than the whole edit', () => {
    const list = dragTextTime(add([], 0), 't0', 'end', 20, 30);
    expect(fitOverlays(list, 5)[0]).toMatchObject({ startSec: 0, endSec: 5 });
  });

  it('leaves texts that fit alone', () => {
    const list = add([], 2);
    expect(fitOverlays(list, 30)).toEqual(list);
  });
});

describe('textOnFill', () => {
  it('matches the native band rule', () => {
    expect(textOnFill('#E8B96C')).toBe('#100B0C');
    expect(textOnFill('#8E2A48')).toBe('#FFFFFF');
  });
});

describe('onlyWordsChanged', () => {
  const base: Timeline = {
    version: 2,
    clips: [],
    music: { trackId: 'm', uri: 'asset:///m.m4a', startSec: 0, gainDb: 0 },
    targetDurationSec: 30,
    keepOriginalAudio: true,
    originalGainDb: -14,
    fadeOutSec: 1,
    aspect: '16:9',
    themeId: null,
    overlays: add([], 2),
  };
  const typed = (words: string): Timeline => ({
    ...base,
    overlays: [{ ...base.overlays[0], text: words }],
  });

  it('is true while only the words change', () => {
    expect(onlyWordsChanged(base, typed('Coast weekend!'))).toBe(true);
  });

  it('is false for moves, new texts, other edits and no change', () => {
    const moved = { ...base, overlays: [{ ...base.overlays[0], x: 0.2 }] };
    expect(onlyWordsChanged(base, moved)).toBe(false);
    expect(
      onlyWordsChanged(base, { ...base, overlays: add(base.overlays, 9) }),
    ).toBe(false);
    expect(onlyWordsChanged(base, { ...typed('Hi'), fadeOutSec: 2 })).toBe(
      false,
    );
    expect(onlyWordsChanged(base, { ...base })).toBe(false);
    expect(onlyWordsChanged(null, base)).toBe(false);
  });
});

describe('adding texts one after another', () => {
  it('a new text at the same spot goes right after the last one, no overlap', () => {
    let list: TextOverlay[] = [];
    for (let i = 0; i < 3; i++) {
      const next = addText(list, {
        id: `t${i}`,
        style: marquee,
        text: '',
        atSec: 4,
        editSec: 30,
        lengthSec: 2,
      });
      if (!next) throw new Error('not added');
      list = next;
    }
    expect(list.map(t => [t.startSec, t.endSec])).toEqual([
      [4, 6],
      [6, 8],
      [8, 10],
    ]);
  });

  it('with no room after, it stays at the playhead (a row of its own)', () => {
    const full = add([], 26, 30); // 26–29
    const next = addText(full, {
      id: 'x',
      style: marquee,
      text: '',
      atSec: 27,
      editSec: 30,
      lengthSec: 2,
    });
    expect(next?.[1]).toMatchObject({ startSec: 27, endSec: 29 });
  });
});

describe('dragging a text onto the beats', () => {
  const grid = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  it('moves and stretches onto the nearest beat', () => {
    const [t] = add([], 1); // 1–4
    const moved = dragTextTime([t], t.id, 'move', 0.7, 30, grid)[0];
    expect(moved.startSec).toBe(1.5);
    expect(moved.endSec).toBe(4.5);
    const longer = dragTextTime([t], t.id, 'end', 0.3, 30, grid)[0];
    expect(longer.endSec).toBe(4.5);
  });
});

describe('textMotionAt', () => {
  const at = (animation: TextOverlay['animation']): TextOverlay => ({
    ...add([], 0)[0],
    startSec: 0,
    endSec: 4,
    text: 'Hello there',
    animation,
  });

  it('offers the presets, None first, the per-letter ones after', () => {
    expect(TEXT_MOTIONS).toEqual([
      'none',
      'fade',
      'pop',
      'slideUp',
      'typewriter',
      'bounce',
      'zoom',
      'twist',
      'flipUp',
      'wave',
      'spiral',
      'depthPop',
      'blurIn',
      'swing',
      'slamWord',
      'punch',
      'splitSlide',
      'stack',
      'maskUp',
      'typeCursor',
      'underline',
      'countUp',
      'trackIn',
    ]);
  });

  it('punch lands big, dips under 1, then rests', () => {
    expect(textMotionAt(at('punch'), 0).scale).toBeCloseTo(1.5);
    const dip = Math.min(
      ...[0.15, 0.2, 0.25].map(s => textMotionAt(at('punch'), s).scale),
    );
    expect(dip).toBeLessThan(1);
    expect(textMotionAt(at('punch'), 1).scale).toBe(1);
  });

  it('typeCursor types with a solid cursor, then blinks', () => {
    const half = textMotionAt(at('typeCursor'), 0.45);
    expect(half.reveal).toBeCloseTo(0.5);
    expect(half.cursor).toBe(1);
    const blinks = [1.0, 1.25, 1.5, 1.75].map(
      s => textMotionAt(at('typeCursor'), s).cursor,
    );
    expect(new Set(blinks)).toEqual(new Set([0, 1]));
  });

  it('underline: words first, then the line sweeps to full', () => {
    expect(textMotionAt(at('underline'), 0.2).underline).toBe(0);
    const mid = textMotionAt(at('underline'), 0.5).underline ?? 0;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(textMotionAt(at('underline'), 1).underline).toBe(1);
  });

  it('none: fully there from the first frame to the last', () => {
    expect(textMotionAt(at('none'), 0)).toEqual({
      alpha: 1,
      dxEm: 0,
      dyEm: 0,
      scale: 1,
      reveal: 1,
    });
  });

  it('every preset settles: fully in after its way in, gone at the end', () => {
    for (const m of TEXT_MOTIONS) {
      const mid = textMotionAt(at(m), 2);
      expect(mid).toMatchObject({ alpha: 1, dxEm: 0, reveal: 1 });
      expect(mid.dyEm).toBeCloseTo(0, 6);
      expect(mid.scale).toBeCloseTo(1, 6);
      if (m !== 'none') expect(textMotionAt(at(m), 4).alpha).toBe(0);
    }
  });

  it('moves while coming in: typewriter reveals, zoom shrinks in, slide up rises', () => {
    expect(textMotionAt(at('typewriter'), 0.6).reveal).toBeCloseTo(0.5);
    expect(textMotionAt(at('zoom'), 0.1).scale).toBeGreaterThan(1.1);
    expect(textMotionAt(at('slideUp'), 0.1).dyEm).toBeGreaterThan(0.1);
    expect(textMotionAt(at('bounce'), 0.1).dyEm).toBeLessThan(0);
    expect(textMotionAt(at('pop'), 0.05).scale).toBeLessThan(1);
  });

  it('without a preset, the style’s own way in', () => {
    const t = at(undefined);
    expect(textMotionAt(t, 0).alpha).toBe(0);
    expect(textMotionAt(t, 2).alpha).toBe(1);
  });

  it('updateText sets and clears the preset', () => {
    const [t] = add([], 0);
    const set = updateText([t], t.id, { animation: 'bounce' })[0];
    expect(set.animation).toBe('bounce');
    expect(
      'animation' in updateText([set], t.id, { animation: undefined })[0],
    ).toBe(false);
  });
});

describe('letterPoseAt', () => {
  const text = (animation: TextOverlay['animation']): TextOverlay => ({
    ...add([], 0)[0],
    startSec: 0,
    endSec: 4,
    text: 'Hello',
    animation,
  });
  const LETTERS = [
    'twist',
    'flipUp',
    'wave',
    'spiral',
    'depthPop',
    'blurIn',
    'swing',
  ] as const;

  it('only the per-letter presets move letters', () => {
    for (const m of LETTERS) expect(isLetterMotion(text(m))).toBe(true);
    expect(isLetterMotion(text('fade'))).toBe(false);
    expect(letterPoseAt(text('fade'), 0, 0, 5)).toMatchObject({
      alpha: 1,
      scaleX: 1,
    });
    // The block itself only fades out.
    expect(textMotionAt(text('twist'), 0).alpha).toBe(1);
    expect(textMotionAt(text('twist'), 4).alpha).toBe(0);
  });

  it('every letter starts hidden, staggered, and settles flat', () => {
    for (const m of LETTERS) {
      const t = text(m);
      expect(letterPoseAt(t, 0, 0, 5).alpha).toBe(0);
      // The next letter is a stagger behind.
      expect(letterPoseAt(t, LETTER_STAGGER_SEC / 2, 1, 5).alpha).toBe(0);
      const settled = letterPoseAt(t, 2.5, 4, 5);
      expect(settled.alpha).toBe(1);
      expect(settled.scaleX).toBeCloseTo(1, 2);
      expect(settled.scaleY).toBeCloseTo(1, 2);
      expect(settled.blurEm).toBeCloseTo(0, 3);
      if (m !== 'wave') expect(Math.abs(settled.rotateDeg)).toBeLessThan(0.5);
    }
  });

  it('moves the way each one says while coming in', () => {
    const mid = LETTER_IN_SEC * 0.15;
    expect(letterPoseAt(text('twist'), mid, 0, 5).scaleX).toBeLessThan(0.9);
    expect(letterPoseAt(text('flipUp'), mid, 0, 5).scaleY).toBeLessThan(0.9);
    expect(letterPoseAt(text('flipUp'), mid, 0, 5).dyEm).toBeGreaterThan(0);
    expect(letterPoseAt(text('spiral'), mid, 0, 5).rotateDeg).toBeLessThan(-20);
    expect(letterPoseAt(text('depthPop'), mid, 0, 5).scaleX).toBeGreaterThan(
      1.1,
    );
    expect(letterPoseAt(text('blurIn'), mid, 0, 5).blurEm).toBeGreaterThan(
      0.05,
    );
    const swing = letterPoseAt(text('swing'), 0.01, 0, 5);
    expect(swing.originYEm).toBe(-0.5);
    expect(Math.abs(swing.rotateDeg)).toBeGreaterThan(30);
  });

  it('wave keeps bobbing, each letter a step behind its neighbour', () => {
    const t = text('wave');
    const gaps = [1.5, 1.8, 2.1, 2.4].map(
      at => letterPoseAt(t, at, 0, 5).dyEm - letterPoseAt(t, at, 1, 5).dyEm,
    );
    expect(Math.max(...gaps.map(Math.abs))).toBeGreaterThan(0.03);
    expect(Math.abs(letterPoseAt(t, 2, 0, 5).dyEm)).toBeLessThanOrEqual(
      0.1 + 1e-9,
    );
  });

  it('long texts stagger tighter: the last letter starts within 0.6 s', () => {
    const t = { ...text('twist'), text: 'x'.repeat(60) };
    expect(letterPoseAt(t, 0.6 + LETTER_IN_SEC + 1e-3, 59, 60).alpha).toBe(1);
  });
});

describe('adding never edits the texts already there', () => {
  it('moved and stretched texts keep their place, start and length', () => {
    const [first] = add([], 4);
    const moved = updateText([first], first.id, { x: 0.2, y: 0.8 });
    const stretched = dragTextTime(moved, first.id, 'end', 2.5, 30);
    const before = JSON.parse(JSON.stringify(stretched));
    for (const atSec of [4, 5, 12]) {
      const next = addText(stretched, {
        id: `n${atSec}`,
        style: getTextStyle('caption'),
        text: '',
        atSec,
        editSec: 30,
        lengthSec: 2,
      });
      expect(next?.[0]).toBe(stretched[0]);
      expect(next?.[0]).toEqual(before[0]);
    }
    expect(stretched).toEqual(before);
  });
});

describe('reel intro letter presets', () => {
  const text = (animation: TextOverlay['animation']): TextOverlay => ({
    ...add([], 0)[0],
    startSec: 0,
    endSec: 4,
    text: 'Go big 2026',
    animation,
  });

  it('word presets move whole words, the next word later', () => {
    const w0 = { index: 0, count: 3 };
    const w1 = { index: 1, count: 3 };
    // Two letters of one word share a pose.
    expect(letterPoseAt(text('slamWord'), 0.1, 0, 11, w0)).toEqual(
      letterPoseAt(text('slamWord'), 0.1, 1, 11, w0),
    );
    // Slam starts big; the second word hasn't started yet.
    expect(
      letterPoseAt(text('slamWord'), 0.01, 0, 11, w0).scaleX,
    ).toBeGreaterThan(2);
    expect(letterPoseAt(text('slamWord'), 0.01, 3, 11, w1).alpha).toBe(0);
    // Split: words from alternate sides.
    expect(letterPoseAt(text('splitSlide'), 0.05, 0, 11, w0).dxEm).toBeLessThan(
      0,
    );
    expect(
      letterPoseAt(text('splitSlide'), 0.15, 3, 11, w1).dxEm,
    ).toBeGreaterThan(0);
    // All at rest once in.
    for (const m of ['slamWord', 'splitSlide', 'stack'] as const) {
      expect(letterPoseAt(text(m), 2, 3, 11, w1)).toMatchObject({
        alpha: 1,
        dxEm: 0,
        dyEm: 0,
        scaleX: 1,
      });
    }
  });

  it('maskUp rises clipped to its line; countUp rolls digits onto their own', () => {
    const m = letterPoseAt(text('maskUp'), 0.05, 0, 11);
    expect(m.clipLine).toBe(true);
    expect(m.dyEm).toBeGreaterThan(0.3);
    expect(letterPoseAt(text('countUp'), 0.1, 7, 11).digitShift).not.toBe(0);
    expect(letterPoseAt(text('countUp'), 3, 7, 11).digitShift ?? 0).toBe(0);
  });

  it('trackIn draws letters in from both sides at once', () => {
    expect(letterPoseAt(text('trackIn'), 0.1, 0, 11).dxEm).toBeLessThan(0);
    expect(letterPoseAt(text('trackIn'), 0.1, 10, 11).dxEm).toBeGreaterThan(0);
    expect(letterPoseAt(text('trackIn'), 1.2, 10, 11).dxEm).toBe(0);
  });
});

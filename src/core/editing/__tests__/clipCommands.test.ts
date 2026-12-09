import { makeSignals } from '../../engine/__fixtures__/signals';
import { editSecOf } from '../../engine/edit';
import { createEditStore } from '../../state/editStore';
import { createHistoryStore } from '../../state/historyStore';
import {
  clipIndexAtSec,
  clipStarts,
  createClipCommands,
  playheadAfter,
} from '../clipCommands';

const footage = [0, 1, 2].map(i =>
  makeSignals({
    uri: `content://v/${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  }),
);
const edit = createEditStore();
const history = createHistoryStore(edit);
let n = 0;
const commands = createClipCommands({
  edit,
  history,
  newId: () => `new${++n}`,
});
const clips = () => edit.getState().timeline?.clips ?? [];
const ids = () => clips().map(c => c.id);
const total = () => clips().reduce((s, c) => s + editSecOf(c), 0);

beforeEach(() => {
  edit.getState().startNew([]);
  edit.getState().setSignals(footage);
  history.getState().clear();
});

describe('clip positions', () => {
  it('knows where each clip starts and which plays when', () => {
    const starts = clipStarts(clips());
    expect(starts[0]).toBe(0);
    expect(starts[starts.length - 1]).toBeCloseTo(total(), 6);
    expect(clipIndexAtSec(clips(), 0)).toBe(0);
    expect(clipIndexAtSec(clips(), starts[1])).toBe(1);
    expect(clipIndexAtSec(clips(), total() + 5)).toBe(clips().length - 1);
  });
});

describe('the playhead when the edit changes', () => {
  it('stays on the same frame when a clip is put in before it', () => {
    const before = clips();
    const at = clipStarts(before)[1] + 0.4; // inside the 2nd clip
    const joined = { ...before[0], id: 'joined' };
    const after = [joined, ...before];
    expect(playheadAfter(before, after, at)).toBeCloseTo(
      clipStarts(after)[2] + 0.4,
      6,
    );
  });

  it('keeps its second when a clip goes in after it', () => {
    const before = clips();
    const at = 0.4;
    const after = [...before, { ...before[0], id: 'joined' }];
    expect(playheadAfter(before, after, at)).toBeCloseTo(at, 6);
  });

  it('keeps its second for any other change (a re-cut, a trim, a removal)', () => {
    const before = clips();
    const at = clipStarts(before)[1] + 0.4;
    const recut = before.map((c, i) => ({ ...c, id: `r${i}` }));
    expect(playheadAfter(before, [recut[0], ...recut], at)).toBe(at);
    const trimmed = [
      { ...before[0], outSec: before[0].outSec - 0.5 },
      ...before.slice(1),
      { ...before[0], id: 'joined' },
    ];
    expect(playheadAfter(before, trimmed, at)).toBe(at);
    expect(playheadAfter(before, before.slice(1), at)).toBe(at);
  });
});

describe('clip commands', () => {
  it('split: the clip under the playhead, on a beat, the second half selected', () => {
    const before = ids();
    const length = total();
    const mid = (clipStarts(clips())[0] + clipStarts(clips())[1]) / 2;
    expect(commands.splitAt(mid)).toBe(1);
    expect(ids()).toEqual([before[0], 'new1', ...before.slice(1)]);
    expect(clips()[1].origin).toBe('user');
    expect(Math.abs(total() - length)).toBeLessThanOrEqual(0.002); // same beats, ms rounding
    expect(history.getState().past).toHaveLength(1);
  });

  it('split right on a cut does nothing', () => {
    expect(commands.splitAt(clipStarts(clips())[1])).toBeNull();
    expect(history.getState().past).toHaveLength(0);
  });

  it('cut before / after: the clip under the playhead loses that part, the rest closes up', () => {
    const before = ids();
    const length = total();
    const [s0, s1] = clipStarts(clips());
    const mid = (s0 + s1) / 2;
    const inBefore = clips()[0].inSec;
    expect(commands.cutAt(mid, 'start')).toBe(0);
    expect(ids()).toEqual(before);
    expect(clips()[0].inSec).toBeGreaterThan(inBefore);
    expect(total()).toBeLessThan(length);
    expect(history.getState().past).toHaveLength(1);
    // Right at its start there is nothing to cut.
    expect(commands.cutAt(0, 'start')).toBeNull();
  });

  it('duplicate puts a copy after it, the copy selected', () => {
    const before = ids();
    expect(commands.duplicate(0)).toBe(1);
    expect(ids()[1]).toMatch(/^new/);
    expect(clips()[1].inSec).toBe(clips()[0].inSec);
    expect(ids()).toHaveLength(before.length + 1);
  });

  it('remove keeps the last clip; Undo brings a removed one back', () => {
    const before = ids();
    expect(commands.remove(1)).toBe(1);
    expect(ids()).toEqual(before.filter((_, i) => i !== 1));
    history.getState().undo();
    expect(ids()).toEqual(before);
    while (clips().length > 1) commands.remove(0);
    expect(commands.remove(0)).toBeNull();
  });

  it('move: same clip moved twice in a row is one Undo step', () => {
    const before = ids();
    expect(commands.move(0, 1)).toBe(1);
    expect(commands.move(1, 2)).toBe(2);
    expect(ids()[2]).toBe(before[0]);
    expect(history.getState().past).toHaveLength(1);
    expect(commands.move(2, 2)).toBeNull();
    history.getState().undo();
    expect(ids()).toEqual(before);
  });

  it('trim: the chosen part, the user’s, on the grid; unchanged is no step', () => {
    const c = clips()[1];
    expect(commands.trim(1, { inSec: c.inSec, outSec: c.outSec })).toBeNull();
    const span = { inSec: c.inSec + 0.5, outSec: c.outSec };
    expect(commands.trim(1, span)).toBe(1);
    expect(clips()[1].inSec).toBeCloseTo(span.inSec, 3);
    expect(clips()[1].origin).toBe('user');
    expect(history.getState().pastLabels[0]).toEqual({
      action: 'trim',
      clip: 2,
    });
  });

  it('volume: kept within 0–2, one Undo step for a drag', () => {
    expect(commands.setVolume(0, 0.4)).toBe(0);
    expect(commands.setVolume(0, 0.3)).toBe(0);
    expect(commands.setVolume(0, 5)).toBe(0);
    expect(clips()[0].volume).toBe(2);
    expect(history.getState().past).toHaveLength(1);
    expect(commands.setVolume(0, 2)).toBeNull();
    history.getState().undo();
    expect(clips()[0].volume).toBeUndefined();
  });

  it('fit: Fit forgets the focus, Fill gets one, one Undo step each', () => {
    const before = history.getState().past.length;
    commands.setFit(0, 'fill');
    expect(commands.setFit(0, 'fit')).toBe(0);
    expect(clips()[0].fit).toBe('fit');
    expect(clips()[0].focus).toBeUndefined();
    expect(commands.setFit(0, 'fit')).toBeNull();
    expect(commands.setFit(0, 'fill', { x: 0.2, y: 0.6 })).toBe(0);
    expect(clips()[0]).toMatchObject({
      fit: 'fill',
      focus: { x: 0.2, y: 0.6 },
    });
    expect(commands.setFit(0, 'fill')).toBeNull();
    expect(commands.setFit(0, 'fill', { x: 0.7, y: 0.6 })).toBe(0);
    expect(clips()[0].focus).toEqual({ x: 0.7, y: 0.6 });
    expect(history.getState().past.length).toBeGreaterThan(before + 1);
  });

  it('zoom: − / + relative to Fill; a pan keeps the zoom, Fit / Fill drop it', () => {
    const src = { width: 1080, height: 1920 }; // a 9:16 clip in a 16:9 edit
    expect(commands.setZoom(0, 1.5, src, '16:9')).toBe(0);
    expect(clips()[0]).toMatchObject({ fit: 'fill', crop: { w: 0.667 } });
    expect(commands.setZoom(0, 1.5, src, '16:9')).toBeNull();
    commands.setFit(0, 'fill', { x: 0.5, y: 0.3 });
    expect(clips()[0].crop?.w).toBe(0.667);
    commands.setZoom(0, 0.5, src, '16:9');
    expect(clips()[0].fit).toBe('fit');
    expect(clips()[0].crop).toBeDefined();
    commands.setFit(0, 'fit');
    expect(clips()[0].crop).toBeUndefined();
  });

  it('speed: one Undo step, cuts stay on the beat, a flat ramp is one speed', () => {
    const id = ids()[1];
    expect(
      commands.setSpeed(1, {
        ramp: [
          { t: 0, speed: 1 },
          { t: 0.5, speed: 0.3 },
          { t: 1, speed: 1 },
        ],
      }),
    ).toBe(1);
    expect(clips()[1].id).toBe(id);
    expect(clips()[1].speedRamp).toHaveLength(3);
    expect(clips()[1].origin).toBe('user');
    expect(history.getState().pastLabels).toEqual([
      { action: 'speed', clip: 2 },
    ]);
    commands.setSpeed(1, {
      ramp: [
        { t: 0, speed: 2 },
        { t: 1, speed: 2 },
      ],
    });
    expect(clips()[1].speedRamp).toBeUndefined();
    expect(clips()[1].speed).toBe(2);
    history.getState().undo();
    history.getState().undo();
    expect(clips()[1].speedRamp).toBeUndefined();
    expect(clips()[1].speed).toBeUndefined();
    expect(commands.setSpeed(99, { speed: 2 })).toBeNull();
  });

  it('transition: one Undo step; a length drag on one cut is one step; Cut removes it', () => {
    expect(commands.setTransition(0, { type: 'crossfade', beats: 1 })).toBe(0);
    expect(clips()[0].transitionOut).toMatchObject({
      type: 'crossfade',
      beats: 1,
    });
    expect(clips()[0].transitionOut?.durationSec).toBeGreaterThan(0);
    expect(history.getState().pastLabels).toEqual([
      { action: 'transition', clip: 1 },
    ]);
    // The same again: nothing changes.
    expect(
      commands.setTransition(0, { type: 'crossfade', beats: 1 }),
    ).toBeNull();
    // Length 2 then 4 (one drag): one more step.
    commands.setTransition(0, { type: 'crossfade', beats: 2 });
    commands.setTransition(0, { type: 'crossfade', beats: 4 });
    expect(history.getState().past).toHaveLength(2);
    expect(clips()[0].transitionOut?.beats).toBe(4);
    commands.setTransition(0, { type: 'cut', beats: 1 });
    expect(clips()[0].transitionOut).toBeUndefined();
    // The last clip has no cut after it.
    expect(
      commands.setTransition(clips().length - 1, { type: 'dip', beats: 1 }),
    ).toBeNull();
    history.getState().undo();
    expect(clips()[0].transitionOut?.beats).toBe(4);
  });

  it('match cut: the next clip moves to the matched frame, same length', () => {
    const b = clips()[1];
    const span = b.outSec - b.inSec;
    expect(commands.matchCut(0, b.inSec + 0.5)).toBe(0);
    expect(clips()[1].inSec).toBeCloseTo(b.inSec + 0.5, 3);
    expect(clips()[1].outSec - clips()[1].inSec).toBeCloseTo(span, 3);
    expect(clips()[0].transitionOut?.type).toBe('match');
    expect(history.getState().pastLabels).toEqual([
      { action: 'transition', clip: 1 },
    ]);
  });
});

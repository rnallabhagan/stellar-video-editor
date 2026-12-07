import { makeSignals } from '../../engine/__fixtures__/signals';
import { createEditStore } from '../editStore';
import {
  COALESCE_MS,
  UNDO_LIMIT,
  createHistoryStore,
  nextRedo,
  nextUndo,
} from '../historyStore';

const useEditStore = createEditStore();
const useHistoryStore = createHistoryStore(useEditStore);

const footage = [0, 1].map(i =>
  makeSignals({
    uri: `content://v/${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
  }),
);

const edit = useEditStore.getState;
const history = useHistoryStore.getState;

beforeEach(() => {
  edit().startNew([]);
  edit().setSignals(footage);
  history().clear();
});

describe('historyStore', () => {
  it('remembers what each step was, through Undo and Redo', () => {
    history().change(() => edit().setTarget(15), '', 1, { action: 'length' });
    history().change(() => edit().setPreset('people'), '', 2, {
      action: 'style',
    });
    expect(nextUndo(history())).toEqual({ action: 'style' });
    history().undo();
    expect(nextUndo(history())).toEqual({ action: 'length' });
    expect(nextRedo(history())).toEqual({ action: 'style' });
    history().redo();
    expect(nextUndo(history())).toEqual({ action: 'style' });
    expect(nextRedo(history())).toBeNull();
    // A drag's later moves don't add a step (or a name).
    history().change(() => edit().setTarget(60), 'k', 10, { action: 'a' });
    history().change(() => edit().setTarget(30), 'k', 20, { action: 'b' });
    expect(history().pastLabels).toHaveLength(history().past.length);
    expect(nextUndo(history())).toEqual({ action: 'a' });
  });

  it('undoes and redoes a change', () => {
    history().change(() => edit().setTarget(15));
    expect(edit().targetDurationSec).toBe(15);
    expect(history().undo()).toBe(true);
    expect(edit().targetDurationSec).toBe(30);
    expect(history().redo()).toBe(true);
    expect(edit().targetDurationSec).toBe(15);
  });

  it('says when there is nothing to undo or redo', () => {
    expect(history().undo()).toBe(false);
    expect(history().redo()).toBe(false);
  });

  it('makes one step of a quick drag with one key', () => {
    history().change(() => edit().setTarget(15), 'drag', 0);
    history().change(() => edit().setTarget(60), 'drag', COALESCE_MS - 1);
    expect(history().past).toHaveLength(1);
    history().change(() => edit().setTarget(30), 'drag', 3 * COALESCE_MS);
    expect(history().past).toHaveLength(2);
  });

  it('clears Redo on a new change and keeps at most the limit', () => {
    history().change(() => edit().setTarget(15));
    history().undo();
    history().change(() => edit().setTarget(60));
    expect(history().future).toEqual([]);
    for (let i = 0; i < UNDO_LIMIT + 5; i++) {
      history().change(() => edit().setTarget(i % 2 ? 15 : 60));
    }
    expect(history().past).toHaveLength(UNDO_LIMIT);
  });
});

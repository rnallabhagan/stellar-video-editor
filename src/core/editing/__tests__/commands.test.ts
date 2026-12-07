import { makeSignals } from '../../engine/__fixtures__/signals';
import { TRACKS } from '../../catalog/music/tracks';
import { createEditStore, NEW_REEL_ASPECT } from '../../state/editStore';
import { featuresFor } from '../../state/features';
import { createHistoryStore } from '../../state/historyStore';
import { createEditCommands, nextTrackId } from '../commands';

const footage = [0, 1, 2].map(i =>
  makeSignals({
    uri: `content://v/${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  }),
);
// Advanced mode: the first edit is cut on the beat (CLAUDE.md §1 "Feature modes").
const useEditStore = createEditStore(() => featuresFor('advanced', false));
const useHistoryStore = createHistoryStore(useEditStore);
const { runAsk, chooseSnap, chooseType, chooseTrack, muteMusic, removeMusic } =
  createEditCommands({
    edit: useEditStore,
    history: useHistoryStore,
  });
const edit = useEditStore.getState;

beforeEach(() => {
  edit().startNew([]);
  edit().setSignals(footage);
  useHistoryStore.getState().clear();
});

describe('a new highlight reel', () => {
  it('takes the shape of its clips: wide footage starts wide', () => {
    expect(edit().timeline?.aspect).toBe('16:9');
  });

  it('starts tall when the clips have no clear shape', () => {
    edit().startNew([]);
    edit().setSignals(footage.map(f => ({ ...f, width: 1080, height: 1080 })));
    expect(edit().timeline?.aspect).toBe(NEW_REEL_ASPECT);
  });
});

describe('runAsk', () => {
  it('changes the length, and Undo puts it back', () => {
    expect(runAsk('Make it 15 s', true)).toEqual({
      kind: 'length',
      sec: 15,
      replaced: false,
      done: true,
    });
    expect(edit().targetDurationSec).toBe(15);
    expect(runAsk('undo', true)).toEqual({ kind: 'undone', done: false });
    expect(edit().targetDurationSec).toBe(30);
  });

  it('says when nothing needs to change', () => {
    expect(runAsk('30 seconds', true)).toEqual({
      kind: 'already',
      done: false,
    });
    expect(runAsk('square', true).done).toBe(true);
    expect(runAsk('square', true)).toEqual({ kind: 'already', done: false });
  });

  it('steps the length and stops at the end', () => {
    runAsk('shorter', true);
    expect(edit().targetDurationSec).toBe(15);
    expect(runAsk('shorter', true)).toEqual({ kind: 'shortest', done: false });
  });

  it('changes style and music', () => {
    expect(runAsk('More faces', true)).toEqual({
      kind: 'style',
      preset: 'people',
      replaced: false,
      done: true,
    });
    expect(edit().preset).toBe('people');
    const before = edit().trackId;
    expect(runAsk('Change the music', true)).toMatchObject({
      kind: 'music',
      trackId: nextTrackId(before),
      done: true,
    });
    expect(edit().trackId).toBe(nextTrackId(before));
  });

  it('keeps length and style when clips are lost', () => {
    expect(runAsk('Make it 15 s', false)).toEqual({
      kind: 'noRescore',
      done: false,
    });
    expect(edit().targetDurationSec).toBe(30);
  });

  it('lists what it can do for anything else', () => {
    expect(runAsk('end on the sunset', true)).toEqual({
      kind: 'unknown',
      done: false,
    });
  });
});

describe('chooseSnap', () => {
  it('moves the clips to 0.1 s steps and back to the beats, one Undo each', () => {
    const before = edit().timeline;
    expect(chooseSnap(true)).toBe(false); // already on the beat
    expect(chooseSnap(false)).toBe(true);
    const free = edit().timeline;
    expect(free?.snapToBeat).toBe(false);
    expect(free?.clips).toHaveLength(before?.clips.length ?? -1);
    // Same order, same lengths (within a 0.1 s step).
    free?.clips.forEach((c, i) => {
      const was = before?.clips[i];
      expect(c.uri).toBe(was?.uri);
      expect(
        Math.abs(c.outSec - c.inSec - ((was?.outSec ?? 0) - (was?.inSec ?? 0))),
      ).toBeLessThan(0.11);
    });
    expect(chooseSnap(true)).toBe(true);
    expect(edit().timeline?.snapToBeat).toBeUndefined();
    expect(useHistoryStore.getState().past).toHaveLength(2);
    useHistoryStore.getState().undo();
    useHistoryStore.getState().undo();
    expect(edit().timeline).toEqual(before);
  });

  it('does nothing on a long video (it always cuts freely)', () => {
    edit().startNew([], [], 'long');
    edit().setSignals(footage);
    expect(chooseSnap(false)).toBe(false);
  });
});

describe('chooseType', () => {
  it('re-makes the edit as a long video and back, one Undo each', () => {
    const reel = edit().timeline;
    expect(chooseType('reel')).toEqual({ changed: false, replaced: false });
    expect(chooseType('long').changed).toBe(true);
    const long = edit().timeline;
    expect(long?.mode).toBe('long');
    expect(long?.aspect).toBe('16:9');
    expect(long?.music.off).toBe(true);
    expect(long?.clips).toHaveLength(footage.length); // every clip whole
    expect(chooseType('reel').changed).toBe(true);
    expect(edit().timeline?.aspect).toBe('9:16');
    useHistoryStore.getState().undo();
    expect(edit().mode).toBe('long');
    useHistoryStore.getState().undo();
    expect(edit().mode).toBe('reel');
    expect(edit().timeline).toEqual(reel);
  });
});

describe('nextTrackId', () => {
  it('goes round the list', () => {
    const last = TRACKS[TRACKS.length - 1];
    expect(nextTrackId(last.id)).toBe(TRACKS[0].id);
  });
});

describe('the music lane menu', () => {
  const music = () => edit().timeline!.music;
  const undo = () => useHistoryStore.getState().undo();

  it('mutes and unmutes the track, each one Undo step', () => {
    const id = music().trackId;
    expect(muteMusic(true)).toBe(true);
    expect(music()).toMatchObject({ trackId: id, muted: true });
    expect(muteMusic(true)).toBe(false);
    undo();
    expect(music().muted).toBeUndefined();
  });

  it('removes the music; choosing a track (even the same one) brings it back', () => {
    const id = music().trackId;
    muteMusic(true);
    expect(removeMusic()).toBe(true);
    expect(music().off).toBe(true);
    expect(music().muted).toBeUndefined();
    expect(removeMusic()).toBe(false);
    expect(chooseTrack(id)).toBe(true);
    expect(music().off).toBeUndefined();
    expect(music().trackId).toBe(id);
    undo();
    expect(music().off).toBe(true);
    undo();
    expect(music()).toMatchObject({ muted: true });
  });

  it('a new track also turns removed music on', () => {
    removeMusic();
    const other = nextTrackId(music().trackId);
    chooseTrack(other);
    expect(music().trackId).toBe(other);
    expect(music().off).toBeUndefined();
  });
});

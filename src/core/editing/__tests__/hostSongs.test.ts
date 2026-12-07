import { makeSignals } from '../../engine/__fixtures__/signals';
import { autoMusicStart } from '../../engine/beats';
import {
  getTrack,
  registerTrack,
  unregisterTrack,
} from '../../catalog/music/tracks';
import { createEditStore } from '../../state/editStore';
import { featuresFor } from '../../state/features';
import { createHistoryStore } from '../../state/historyStore';
import type { Track } from '../../types/music';
import { createEditCommands } from '../commands';

const footage = [0, 1, 2].map(i =>
  makeSignals({
    uri: `content://v/${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  }),
);

/** A 120 BPM host song of [durationSec]. */
function hostSong(id: string, over: Partial<Track> = {}): Track {
  const durationSec = over.durationSec ?? 120;
  const beats = Array.from(
    { length: Math.floor(durationSec * 2) },
    (_, i) => i * 0.5 + 0.25,
  );
  return {
    id: `host-audio:${id}`,
    title: id,
    bpm: 120,
    beats,
    downbeats: beats.filter((_, i) => i % 4 === 0),
    durationSec,
    audioUri: `host:audio%3A${id}`,
    source: 'host',
    confidence: 1,
    ...over,
  };
}

const store = createEditStore(() => featuresFor('advanced', false));
const history = createHistoryStore(store);
const commands = createEditCommands({ edit: store, history });
const edit = store.getState;
const music = () => edit().timeline?.music;

const sure = hostSong('sure');
const unsure = hostSong('unsure', { confidence: 0.1 });

beforeAll(() => {
  registerTrack(sure);
  registerTrack(unsure);
});
afterAll(() => {
  unregisterTrack(sure.id);
  unregisterTrack(unsure.id);
});
beforeEach(() => {
  edit().startNew([]);
  edit().setSignals(footage);
  history.getState().clear();
});

describe('autoMusicStart', () => {
  // Quiet intro, a loud chorus from 60 s to 90 s, quiet again.
  const loudness = Array.from({ length: 120 }, (_, s) =>
    s >= 60 && s < 90 ? 0.8 : 0.2,
  );

  it('starts at the loudest stretch, on a downbeat', () => {
    const start = autoMusicStart({ ...sure, loudness }, true);
    expect(start).toBe(60.25);
    expect(sure.downbeats).toContain(start);
  });

  it('on whole seconds when the beats aren’t sure', () => {
    expect(autoMusicStart({ ...unsure, loudness }, false)).toBe(60);
  });

  it('a stretch must fit before the end', () => {
    const late = loudness.map((_, s) => (s >= 110 ? 1 : 0.1));
    expect(
      autoMusicStart({ ...sure, loudness: late }, true),
    ).toBeLessThanOrEqual(90);
  });

  it('keeps the first downbeat for an even song or without loudness', () => {
    expect(
      autoMusicStart({ ...sure, loudness: loudness.map(() => 0.5) }, true),
    ).toBe(0.25);
    expect(autoMusicStart(sure, true)).toBe(0.25);
  });
});

describe('a host song as the music', () => {
  it('is cut on its beats from its start point', () => {
    registerTrack({ ...sure, startSec: 20.25 });
    expect(commands.chooseTrack(sure.id)).toBe(true);
    expect(music()).toMatchObject({ trackId: sure.id, startSec: 20.25 });
    expect(edit().timeline?.snapToBeat).toBeUndefined();
    registerTrack(sure);
  });

  it('without a sure beat, cuts freely; a sure song brings the beat back', () => {
    commands.chooseTrack(unsure.id);
    expect(edit().timeline?.snapToBeat).toBe(false);
    expect(edit().timeline?.clips.length).toBeGreaterThan(0);
    expect(commands.chooseSnap(true)).toBe(false);
    commands.chooseTrack(sure.id);
    expect(edit().timeline?.snapToBeat).toBeUndefined();
  });

  it('a hand-edited edit keeps its clips and still cuts freely', () => {
    const t = edit().timeline;
    if (!t) throw new Error('no edit');
    store.setState({
      timeline: {
        ...t,
        clips: t.clips.map((c, i) => (i === 0 ? { ...c, origin: 'user' } : c)),
      },
    });
    commands.chooseTrack(unsure.id);
    expect(edit().timeline?.snapToBeat).toBe(false);
    expect(edit().timeline?.clips[0].origin).toBe('user');
  });

  it('Start at cuts again from the new point, one Undo step', () => {
    commands.chooseTrack(sure.id);
    expect(commands.restartMusic()).toBe(false); // nothing moved
    registerTrack({ ...sure, startSec: 40.25 });
    expect(commands.restartMusic()).toBe(true);
    expect(music()?.startSec).toBe(40.25);
    history.getState().undo();
    expect(music()?.startSec).toBe(getTrack(sure.id).downbeats[0]);
    registerTrack(sure);
  });
});

import { makeSignals } from '../../engine/__fixtures__/signals';
import { DEFAULT_TRACK_ID, TRACKS } from '../../catalog/music/tracks';
import { createEditStore, snapshotEdit } from '../editStore';
import { createEditingModeStore, featuresFor } from '../features';

const settings = new Map<string, string>();
const useEditingMode = createEditingModeStore({
  get: async k => settings.get(k) ?? null,
  set: async (k, v) => void settings.set(k, v),
});

const useEditStore = createEditStore(() =>
  featuresFor(useEditingMode.getState().mode, false),
);

const footage = [0, 1, 2].map(i =>
  makeSignals({
    uri: `content://v/${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  }),
);

// Advanced mode: beat-snapped first edits and the add-on (src/features.ts).
beforeEach(() => {
  useEditingMode.setState({ mode: 'advanced' });
  useEditStore.getState().startNew([]);
});

describe('editStore music', () => {
  it('starts with the default track', () => {
    useEditStore.getState().setSignals(footage);
    expect(useEditStore.getState().timeline?.music.trackId).toBe(
      DEFAULT_TRACK_ID,
    );
  });

  it('re-cuts the edit on the new track', () => {
    useEditStore.getState().setSignals(footage);
    const other = TRACKS.find(t => t.id !== DEFAULT_TRACK_ID);
    if (!other) throw new Error('need two tracks');

    useEditStore.getState().setTrack(other.id);
    const s = useEditStore.getState();
    expect(s.trackId).toBe(other.id);
    expect(s.timeline?.music.trackId).toBe(other.id);
    expect(s.timeline?.music.uri).toBe(other.audioUri);

    // Every cut lands on one of the new track's beats.
    const beats = other.beats;
    let t = s.timeline?.music.startSec ?? 0;
    for (const clip of s.timeline?.clips ?? []) {
      t += clip.outSec - clip.inSec;
      const nearest = Math.min(...beats.map(b => Math.abs(b - t)));
      expect(nearest).toBeLessThan(0.01);
    }
  });

  it('keeps hand edits when the same track is picked again', () => {
    useEditStore.getState().setSignals(footage);
    const before = useEditStore.getState().timeline;
    useEditStore.getState().setTrack(DEFAULT_TRACK_ID);
    expect(useEditStore.getState().timeline).toBe(before);
  });
});

describe('editStore snapshots (Studio undo)', () => {
  it('puts back hand edits that a rebuild would lose', () => {
    useEditStore.getState().setSignals(footage);
    const clips = useEditStore.getState().timeline?.clips ?? [];
    useEditStore.getState().applyClips(clips.slice(0, 1)); // a hand edit
    const before = snapshotEdit(useEditStore.getState());

    useEditStore.getState().setPreset('scenic'); // rebuild drops it
    expect(useEditStore.getState().preset).toBe('scenic');
    expect(useEditStore.getState().timeline).not.toBe(before.timeline);

    useEditStore.getState().restoreEdit(before);
    const s = useEditStore.getState();
    expect(s.preset).toBe(before.preset);
    expect(s.timeline).toBe(before.timeline);
    expect(s.timeline?.clips).toHaveLength(1);
    expect(s.durationSec).toBe(before.durationSec);
  });
});

import { makeSignals } from '../../engine/__fixtures__/signals';
import type { Project } from '../../types/project';
import { createEditStore } from '../editStore';
import { createEditingModeStore, featuresFor } from '../features';

const settings = new Map<string, string>();
const useEditingMode = createEditingModeStore({
  get: async k => settings.get(k) ?? null,
  set: async (k, v) => void settings.set(k, v),
});

// Each test file works on its own edit (the app binds one to React).
const useEditStore = createEditStore(() =>
  featuresFor(useEditingMode.getState().mode, false),
);

const clipLength = (): number =>
  (useEditStore.getState().timeline?.clips ?? []).reduce(
    (sum, c) => sum + (c.outSec - c.inSec),
    0,
  );

const footage = [0, 1, 2, 3].map(i =>
  makeSignals({
    uri: `content://v/${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  }),
);

beforeEach(() => useEditStore.getState().startNew([]));

describe('editStore', () => {
  it('has no timeline until signals arrive', () => {
    useEditStore.getState().startNew(['content://v/0']);
    expect(useEditStore.getState().timeline).toBeNull();
    expect(useEditStore.getState().sourceUris).toEqual(['content://v/0']);
  });

  it('builds a timeline when signals are set', () => {
    useEditStore.getState().setSignals(footage);
    const s = useEditStore.getState();
    expect(s.timeline?.clips.length).toBeGreaterThan(0);
    expect(s.durationSec).toBeCloseTo(clipLength(), 3);
  });

  it('a new edit takes the shape of most of its clip time; a saved one keeps its own', () => {
    const upright = footage.map(f => ({ ...f, rotation: 90 }));
    useEditStore.getState().setSignals(upright.slice(0, 1));
    expect(useEditStore.getState().timeline?.aspect).toBe('9:16');
    // Still analysing: more wide clips than upright ones turn it wide.
    useEditStore.getState().setSignals([upright[0], ...footage.slice(1)]);
    expect(useEditStore.getState().timeline?.aspect).toBe('16:9');
    useEditStore.getState().setSignals(upright);
    const t = useEditStore.getState().timeline;
    expect(t?.aspect).toBe('9:16');
    expect(t?.clips.every(c => c.fit === 'fill')).toBe(true);
    useEditStore.getState().markSaved('p-shape', 1);
    useEditStore.getState().setSignals(footage);
    expect(useEditStore.getState().timeline?.aspect).toBe('9:16');
  });

  it('a long video of upright clips starts 9:16 too', () => {
    useEditStore.getState().startNew([], [], 'long');
    useEditStore
      .getState()
      .setSignals(footage.map(f => ({ ...f, rotation: 270 })));
    expect(useEditStore.getState().timeline?.aspect).toBe('9:16');
  });

  it('rebuilds on length change', () => {
    useEditStore.getState().setSignals(footage);
    useEditStore.getState().setTarget(15);
    const short = clipLength();
    useEditStore.getState().setTarget(60);
    expect(clipLength()).toBeGreaterThan(short);
    expect(useEditStore.getState().timeline?.targetDurationSec).toBe(60);
  });

  it('keep-original-sound only flips the flag, not the picks', () => {
    useEditStore.getState().setSignals(footage);
    const before = useEditStore.getState().timeline?.clips;
    useEditStore.getState().setKeepOriginalAudio(false);
    const t = useEditStore.getState().timeline;
    expect(t?.keepOriginalAudio).toBe(false);
    expect(t?.clips).toBe(before);
  });

  it('reopens a saved project as it was saved', () => {
    useEditStore.getState().setSignals(footage);
    const timeline = useEditStore.getState().timeline;
    if (!timeline) throw new Error('no timeline');
    const project: Project = {
      id: 'p1',
      title: 'Nov 12 edit',
      createdAt: 1,
      updatedAt: 2,
      sourceUris: footage.map(f => f.uri),
      preset: 'people',
      timeline: { ...timeline, targetDurationSec: 15 },
    };
    useEditStore.getState().startNew([]);
    useEditStore.getState().openProject(project, footage);
    const s = useEditStore.getState();
    expect(s.projectId).toBe('p1');
    expect(s.preset).toBe('people');
    expect(s.targetDurationSec).toBe(15);
    expect(s.timeline?.clips).toEqual(timeline.clips);
  });
});

describe('editStore texts (Phase 12)', () => {
  const text = (startSec: number, endSec: number) => ({
    id: `t${startSec}`,
    kind: 'text' as const,
    text: 'Hello',
    startSec,
    endSec,
    x: 0.5,
    y: 0.5,
    styleId: 'marquee',
  });

  it('keeps texts through a re-edit, inside the new length', () => {
    useEditStore.getState().setSignals(footage);
    useEditStore.getState().setTarget(60);
    const long = clipLength();
    useEditStore.getState().setOverlays([text(1, 4), text(long - 3, long)]);
    useEditStore.getState().setTarget(15);
    const t = useEditStore.getState().timeline;
    const end = clipLength();
    expect(t?.overlays).toHaveLength(2);
    expect(t?.overlays[0]).toMatchObject({ startSec: 1, endSec: 4 });
    expect(t?.overlays[1].endSec).toBeLessThanOrEqual(end + 1e-6);
  });

  it('keeps texts when clips are applied', () => {
    useEditStore.getState().setSignals(footage);
    useEditStore.getState().setOverlays([text(1, 3)]);
    const clips = useEditStore.getState().timeline?.clips ?? [];
    useEditStore.getState().applyClips(clips.slice(0, 1));
    const t = useEditStore.getState().timeline;
    expect(t?.overlays).toHaveLength(1);
    expect(t?.overlays[0].endSec).toBeLessThanOrEqual(clipLength() + 1e-6);
  });

  it('never brings a deleted clip back on a length change', () => {
    useEditStore.getState().setSignals(footage);
    useEditStore.getState().setTarget(60);
    const clips = useEditStore.getState().timeline?.clips ?? [];
    const gone = clips[1];
    useEditStore.getState().applyClips(clips.filter(c => c.id !== gone.id));
    for (const target of [30, 60] as const) {
      useEditStore.getState().setTarget(target);
      const back = useEditStore
        .getState()
        .timeline?.clips.filter(
          c =>
            c.uri === gone.uri &&
            c.inSec < gone.outSec &&
            c.outSec > gone.inSec,
        );
      expect(back).toEqual([]);
    }
  });
});

describe('editStore editing mode', () => {
  afterEach(() => useEditingMode.setState({ mode: 'standard' }));

  it('Standard: a new edit cuts freely, and a re-edit keeps that', () => {
    useEditingMode.setState({ mode: 'standard' });
    useEditStore.getState().startNew(footage.map(f => f.uri));
    useEditStore.getState().setSignals(footage);
    expect(useEditStore.getState().timeline?.snapToBeat).toBe(false);
    useEditStore.getState().setPreset('scenic');
    expect(useEditStore.getState().timeline?.snapToBeat).toBe(false);
  });

  it('Advanced: a new edit is cut on the beat', () => {
    useEditingMode.setState({ mode: 'advanced' });
    useEditStore.getState().startNew(footage.map(f => f.uri));
    useEditStore.getState().setSignals(footage);
    expect(useEditStore.getState().timeline?.snapToBeat).toBeUndefined();
  });

  it('switching mode leaves the edit in progress alone', () => {
    useEditingMode.setState({ mode: 'advanced' });
    useEditStore.getState().startNew(footage.map(f => f.uri));
    useEditStore.getState().setSignals(footage);
    const before = useEditStore.getState().timeline;
    useEditingMode.getState().setMode('standard');
    useEditStore.getState().setTarget(30);
    expect(useEditStore.getState().timeline?.snapToBeat).toBeUndefined();
    expect(before?.snapToBeat).toBeUndefined();
  });
});

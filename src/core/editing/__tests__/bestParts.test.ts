import { getTrack } from '../../catalog/music/tracks';
import { makeSignals } from '../../engine/__fixtures__/signals';
import { PRESETS } from '../../engine/presets';
import { gridFor } from '../../engine/trim';
import { createEditStore } from '../../state/editStore';
import { featuresFor } from '../../state/features';
import {
  dropPart,
  keepPart,
  leftOutReason,
  otherPart,
  partIds,
  partsChanged,
  sourcesOf,
  startParts,
  stepPart,
  videoOrder,
} from '../bestParts';

const footage = [0, 1, 2].map(i =>
  makeSignals({
    uri: `v://${i}`,
    durationSec: 90, // room for another part beside 4 spares per video
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  }),
);
// Advanced: cut on the beat, like the grid below.
const edit = createEditStore(() => featuresFor('advanced', false));
edit.getState().startNew([]);
edit.getState().setSignals(footage);
const state = edit.getState();
const timeline = state.timeline;
if (!timeline) throw new Error('no edit');
const preset = PRESETS[state.preset];
const grid = gridFor(
  getTrack(timeline.music.trackId),
  timeline.music.startSec,
  false,
);
const order = videoOrder(footage, timeline.clips);
const start = startParts(timeline.clips, footage, preset, grid);

describe('best parts draft', () => {
  it('lists each video’s parts: in the edit and left out', () => {
    const sources = sourcesOf(start, order, footage);
    expect(sources.map(s => s.uri)).toEqual(['v://0', 'v://1', 'v://2']);
    const kept = sources.reduce((n, s) => n + s.kept.length, 0);
    expect(kept).toBe(timeline.clips.length);
    expect(start.spares.length).toBeGreaterThan(0);
    expect(start.selected).toBe(timeline.clips[0].id);
    expect(partsChanged(start, timeline.clips)).toBe(false);
  });

  it('↑ / ↓ walk every part, video by video, left to right', () => {
    const sources = sourcesOf(start, order, footage);
    const ids = partIds(sources);
    expect(new Set(ids).size).toBe(timeline.clips.length + start.spares.length);
    expect(stepPart(sources, ids[0], -1)).toBe(ids[0]);
    expect(stepPart(sources, ids[0], 1)).toBe(ids[1]);
    expect(stepPart(sources, ids[ids.length - 1], 1)).toBe(ids[ids.length - 1]);
  });

  it('keep puts a spare in the edit as yours; drop takes it out again', () => {
    const spare = start.spares[0];
    const kept = keepPart(start, spare.id, grid, order);
    expect(kept?.clips).toHaveLength(timeline.clips.length + 1);
    expect(kept?.clips.find(c => c.id === spare.id)?.origin).toBe('user');
    expect(kept?.selected).toBe(spare.id);
    expect(partsChanged(kept!, timeline.clips)).toBe(true);
    const dropped = dropPart(kept!, spare.id, grid);
    if (!dropped || dropped === 'last') throw new Error('not dropped');
    expect(dropped.clips).toHaveLength(timeline.clips.length);
    expect(dropped.spares.find(s => s.id === spare.id)?.dropped).toBe(true);
    expect(keepPart(start, 'nope', grid, order)).toBeNull();
  });

  it('an edit keeps at least one part', () => {
    const one = { ...start, clips: [start.clips[0]] };
    expect(dropPart(one, start.clips[0].id, grid)).toBe('last');
  });

  it('try another part moves the box, then starts over', () => {
    let draft = start;
    let tried: { inSec: number; outSec: number }[] = [];
    const firstIn = draft.clips[0].inSec;
    const seen = new Set<number>([firstIn]);
    for (let k = 0; k < 6; k++) {
      const next = otherPart(draft, footage, preset, grid, tried);
      if (!next) break;
      draft = next.draft;
      tried = next.tried;
      const clip = draft.clips.find(c => c.id === draft.selected);
      expect(clip?.origin).toBe('user');
      seen.add(clip?.inSec ?? -1);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('says why a part was left out', () => {
    const sources = sourcesOf(start, order, footage);
    const spare = start.spares[0];
    expect(['share', 'full']).toContain(
      leftOutReason(
        spare,
        sources,
        footage,
        timeline.targetDurationSec,
        preset,
      ),
    );
    expect(
      leftOutReason(
        { ...spare, dropped: true },
        sources,
        footage,
        timeline.targetDurationSec,
        preset,
      ),
    ).toBe('dropped');
  });
});

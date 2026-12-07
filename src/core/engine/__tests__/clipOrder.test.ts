import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { buildTimeline } from '../buildTimeline';
import { sortByDateTaken } from '../select';
import { createEditStore } from '../../state/editStore';
import type { Project } from '../../types/project';

const track = makeTrack(118, 180);

/** Three lively videos; filmed in the order c, a, b. */
const lively = (uri: string, createdAtMs: number | null) =>
  makeSignals({
    uri,
    durationSec: 30,
    createdAtMs,
    motion: t => 0.1 + 0.3 * Math.max(0, Math.sin(t)),
    rms: t => 0.1 + 0.2 * Math.max(0, Math.cos(t / 2)),
  });
const a = lively('v:a', 2000);
const b = lively('v:b', 3000);
const c = lively('v:c', 1000);

/** The videos in the order their moments come in the edit. */
const sourcesInEdit = (uris: string[]): string[] =>
  uris.filter((uri, i) => uris.indexOf(uri) === i);

describe('clip order (§9.5.8, web Chosen clips)', () => {
  it('by default the edit follows the filming dates', () => {
    const { timeline } = buildTimeline({
      clips: [a, b, c],
      preset: 'action',
      targetDurationSec: 30,
      track,
    });
    expect(sourcesInEdit(timeline.clips.map(x => x.uri))).toEqual([
      'v:c',
      'v:a',
      'v:b',
    ]);
    expect(timeline.clipOrder).toBeUndefined(); // the phone's timelines don't change
  });

  it('a given order is kept, whatever the dates; moments of a video by in-point', () => {
    const { timeline } = buildTimeline({
      clips: [b, a, c],
      preset: 'action',
      targetDurationSec: 30,
      track,
      order: 'given',
    });
    const uris = timeline.clips.map(x => x.uri);
    expect(sourcesInEdit(uris)).toEqual(['v:b', 'v:a', 'v:c']);
    for (const uri of ['v:a', 'v:b', 'v:c']) {
      const ins = timeline.clips.filter(x => x.uri === uri).map(x => x.inSec);
      expect(ins).toEqual([...ins].sort((p, q) => p - q));
    }
    expect(timeline.clipOrder).toBe('given');
  });

  it('sortByDateTaken lists videos the way a date-ordered edit does', () => {
    const items = [
      { id: 1, at: 3000 },
      { id: 2, at: null },
      { id: 3, at: 1000 },
      { id: 4, at: null },
      { id: 5, at: 1000 },
    ];
    expect(sortByDateTaken(items, i => i.at).map(i => i.id)).toEqual([
      3, 5, 1, 2, 4,
    ]);
    expect(items[0].id).toBe(1); // a new list, the input is untouched
  });

  it('the edit keeps its order through re-cuts and when reopened', () => {
    const edit = createEditStore();
    edit.getState().startNew(['v:b', 'v:a', 'v:c'], [], 'reel', 'given');
    edit.getState().setSignals([b, a, c]);
    const first = edit.getState().timeline;
    expect(sourcesInEdit(first?.clips.map(x => x.uri) ?? [])).toEqual([
      'v:b',
      'v:a',
      'v:c',
    ]);

    edit.getState().setPreset('scenic'); // a re-cut
    const recut = edit.getState().timeline?.clips.map(x => x.uri) ?? [];
    expect(sourcesInEdit(recut)).toEqual(['v:b', 'v:a', 'v:c']);

    // Saved and reopened: the order comes back with the timeline.
    const timeline = edit.getState().timeline;
    if (!timeline) throw new Error('no edit');
    const project: Project = {
      id: 'p1',
      title: 'Order',
      createdAt: 1,
      updatedAt: 1,
      sourceUris: ['v:b', 'v:a', 'v:c'],
      preset: 'scenic',
      timeline,
    };
    const reopened = createEditStore();
    reopened.getState().openProject(project, [b, a, c]);
    expect(reopened.getState().clipOrder).toBe('given');
    reopened.getState().setTarget(15);
    const again = reopened.getState().timeline?.clips.map(x => x.uri) ?? [];
    expect(sourcesInEdit(again)).toEqual(
      sourcesInEdit(recut).filter(uri => again.includes(uri)),
    );
  });

  it('a new edit starts by date unless told otherwise', () => {
    const edit = createEditStore();
    edit.getState().startNew(['v:b', 'v:a', 'v:c'], [], 'reel', 'given');
    edit.getState().startNew(['v:a', 'v:b']);
    expect(edit.getState().clipOrder).toBe('date');
  });
});

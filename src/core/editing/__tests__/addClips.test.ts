import { makeSignals } from '../../engine/__fixtures__/signals';
import { createEditStore } from '../../state/editStore';
import { createHistoryStore } from '../../state/historyStore';
import { createPendingClipsStore } from '../../state/pendingClipsStore';
import type { ClipSignals } from '../../types/signals';
import { MOMENTS_PER_ADDED_VIDEO, createClipAdder } from '../addClips';

const video = (uri: string, i: number): ClipSignals =>
  makeSignals({
    uri,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
    rms: t => 0.1 + 0.4 * Math.max(0, Math.cos(t / 2 + i)),
  });

const footage = [0, 1].map(i => video(`v://${i}`, i));
const library: Record<string, ClipSignals> = {
  'v://new': video('v://new', 9),
  'v://new2': video('v://new2', 10),
};
const edit = createEditStore();
const history = createHistoryStore(edit);
const pending = createPendingClipsStore();
const adder = createClipAdder({
  edit,
  history,
  pending,
  analysis: {
    analyzeWithCache: async uri => {
      const signals = library[uri];
      if (!signals) throw new Error('unreadable');
      return { signals, fromCache: false };
    },
  },
});
const uris = () => edit.getState().timeline?.clips.map(c => c.uri) ?? [];
const clipsOf = (uri: string) =>
  edit.getState().timeline?.clips.filter(c => c.uri === uri) ?? [];

beforeEach(() => {
  edit.getState().startNew([]);
  edit.getState().setSignals(footage);
  history.getState().clear();
  pending.setState({ pending: [] });
});

describe('adding clips without re-making the edit', () => {
  it('a new video’s highlights join the end, analysed and in order; one Undo step', async () => {
    const before = uris();
    const seen: string[] = [];
    const r = await adder.addVideos(['v://new', 'v://gone'], (d, n) =>
      seen.push(`${d}/${n}`),
    );
    // Its best moments, not the whole video and not just one.
    const moments = clipsOf('v://new');
    expect(moments.length).toBeGreaterThan(1);
    expect(moments.length).toBeLessThanOrEqual(MOMENTS_PER_ADDED_VIDEO);
    expect(r).toEqual({ added: moments.length, unreadable: 1 });
    expect(seen).toEqual(['1/2', '2/2']);
    expect(uris()).toEqual([...before, ...moments.map(() => 'v://new')]);
    // In the video's own time order, each a short moment picked by the analysis.
    const ins = moments.map(c => c.inSec);
    expect(ins).toEqual([...ins].sort((a, b) => a - b));
    for (const c of moments) {
      expect(c.outSec - c.inSec).toBeLessThan(40);
      expect(c.origin).toBe('auto');
      expect(c.score).toBeGreaterThan(0);
    }
    expect(edit.getState().sourceUris).toContain('v://new');
    expect(history.getState().pastLabels).toEqual([{ action: 'add' }]);
    history.getState().undo();
    expect(uris()).toEqual(before);
  });

  it('shows a placeholder per video until its part joins; a failed one stays for Retry', async () => {
    const before = uris();
    const seen: string[][] = [];
    const stop = pending.subscribe(s =>
      seen.push(s.pending.map(p => `${p.uri}:${p.status}`)),
    );
    const r = await adder.addVideos(['v://new', 'v://gone', 'v://new2']);
    stop();
    const added = clipsOf('v://new').length + clipsOf('v://new2').length;
    expect(r).toEqual({ added, unreadable: 1 });
    // All three at once, then each resolves in place.
    expect(seen[0]).toEqual([
      'v://new:reading',
      'v://gone:reading',
      'v://new2:reading',
    ]);
    expect(pending.getState().pending.map(p => `${p.uri}:${p.status}`)).toEqual(
      ['v://gone:failed'],
    );
    expect(uris()).toEqual([
      ...before,
      ...clipsOf('v://new').map(c => c.uri),
      ...clipsOf('v://new2').map(c => c.uri),
    ]);
    // One Undo step per video.
    expect(history.getState().pastLabels).toEqual([
      { action: 'add' },
      { action: 'add' },
    ]);
    // Retry: still unreadable, then readable.
    const [failed] = pending.getState().pending;
    expect(await adder.retryPending(failed.id)).toBe(false);
    expect(pending.getState().pending[0].status).toBe('failed');
    library['v://gone'] = video('v://gone', 11);
    expect(await adder.retryPending(failed.id)).toBe(true);
    expect(pending.getState().pending).toEqual([]);
    expect(uris()).toContain('v://gone');
    delete library['v://gone'];
  });

  it('videos already in the edit aren’t added again', async () => {
    expect(await adder.addVideos(['v://0'])).toEqual({
      added: 0,
      unreadable: 0,
    });
    expect(history.getState().past).toHaveLength(0);
  });

  it('a video dragged onto the track gives another part, where it lands', () => {
    const before = uris();
    expect(adder.addPartAt('v://1', 0)).toBe(0);
    expect(uris()[0]).toBe('v://1');
    expect(uris()).toHaveLength(before.length + 1);
    expect(edit.getState().timeline?.clips[0].origin).toBe('user');
    expect(adder.addPartAt('v://unknown', 0)).toBeNull();
  });
});

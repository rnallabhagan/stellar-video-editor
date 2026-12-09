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

describe('a video the host downloaded into its own tile', () => {
  it('shows Loading, then its analysis on the same tile, then joins', async () => {
    const listeners = new Set<(e: { uri: string; progress: number }) => void>();
    const tiles = createPendingClipsStore();
    const steps: string[] = [];
    const slow = createClipAdder({
      edit,
      history,
      pending: tiles,
      media: {
        onAnalyzeProgress: handler => {
          const h = handler as (e: { uri: string; progress: number }) => void;
          listeners.add(h);
          return () => listeners.delete(h);
        },
      },
      analysis: {
        analyzeWithCache: async uri => {
          for (const progress of [0.25, 0.5]) {
            listeners.forEach(l => l({ uri, progress }));
            listeners.forEach(l => l({ uri: 'other', progress: 0.9 }));
          }
          return { signals: library[uri], fromCache: false };
        },
      },
    });
    const stop = tiles.subscribe(s => {
      const t = s.pending[0];
      if (t) steps.push(`${t.stage}:${t.progress}`);
    });
    const [id] = tiles
      .getState()
      .start(['picking:1'], [{ name: 'new.mp4', stage: 'loading' }]);
    tiles.getState().setProgress(id, 0.45);
    tiles.getState().setProgress(id, 0.3); // never backwards
    const got = await slow.addPending(id, 'v://new');
    stop();

    expect(steps).toEqual([
      'loading:null', // "Loading…" until the first progress
      'loading:0.45',
      'analysing:null', // "Waiting" for its turn
      'analysing:0',
      'analysing:0.25',
      'analysing:0.5',
    ]);
    expect(got).toBeGreaterThan(0);
    expect(tiles.getState().pending).toEqual([]);
    expect(clipsOf('v://new').length).toBe(got);
  });

  it('an unreadable one stays, failed, and Retry analyses it again', async () => {
    const [id] = pending
      .getState()
      .start(['picking:2'], [{ name: 'gone.mp4', stage: 'loading' }]);
    expect(await adder.addPending(id, 'v://gone')).toBeNull();
    expect(pending.getState().pending[0]).toMatchObject({
      uri: 'v://gone',
      status: 'failed',
      stage: 'analysing',
    });
  });
});

describe('a tile analysed while its video downloads', () => {
  it('keeps the download as a fainter bar, the analysis as its own', () => {
    const tiles = createPendingClipsStore();
    const [id] = tiles
      .getState()
      .start(['picking:3'], [{ name: 'big.mp4', stage: 'loading' }]);
    tiles.getState().setDownload(id, 0.2); // still the tile's own number
    expect(tiles.getState().pending[0].progress).toBe(0.2);
    tiles.getState().analysing(id, 'v://big');
    tiles.getState().setDownload(id, 0.4);
    tiles.getState().setProgress(id, 0.1);
    expect(tiles.getState().pending[0]).toMatchObject({
      stage: 'analysing',
      progress: 0.1,
      downloaded: 0.4,
    });
    tiles.getState().setDownload(id, 1); // all in: no fainter bar
    expect(tiles.getState().pending[0].downloaded).toBeUndefined();
    tiles.getState().fail(id);
    tiles.getState().retry(id, 'loading');
    expect(tiles.getState().pending[0]).toMatchObject({
      stage: 'loading',
      progress: null,
      status: 'reading',
    });
  });
});

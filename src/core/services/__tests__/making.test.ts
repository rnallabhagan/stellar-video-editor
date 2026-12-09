import { makeSignals } from '../../engine/__fixtures__/signals';
import type { AnalysisCache, ProjectRepository } from '../../ports/storage';
import { createEditStore } from '../../state/editStore';
import { createHistoryStore } from '../../state/historyStore';
import { createProjectsStore } from '../../state/projectsStore';
import type {
  AnalyzeProgress,
  ClipSignals,
  ProbeResult,
  StellarMediaErrorCode,
} from '../../types/media';
import type { Project } from '../../types/project';
import { createAnalysisService } from '../analysis';
import { createVideoMaker, makingProgress, type MakingDeps } from '../making';
import { createProjectService } from '../projects';

const NOW = new Date(2026, 10, 30, 12, 0).getTime();

/** A media error the way the engines reject: an Error with a code. */
class CodedError extends Error {
  constructor(readonly code: StellarMediaErrorCode) {
    super(code);
  }
}

const clip = (uri: string, durationSec = 40, createdAtMs = 0): ClipSignals =>
  makeSignals({
    uri,
    durationSec,
    createdAtMs,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t)),
    rms: t => 0.1 + 0.2 * Math.max(0, Math.cos(t / 3)),
  });

/** A clip being analysed: the test decides when (and how) it finishes. */
type Pending = {
  uri: string;
  finish: () => void;
  fail: (code: StellarMediaErrorCode) => void;
};

/**
 * The media engine as the maker sees it. Clips in `library` can be read;
 * other uris fail with E_DECODE. `hold` keeps analyses waiting until the
 * test finishes them.
 */
function fakeMedia(library: ClipSignals[], hold = false) {
  const listeners = new Set<(e: AnalyzeProgress) => void>();
  const pending: Pending[] = [];
  const analysed: string[] = [];
  const media = {
    probe: vi.fn(async (uri: string): Promise<ProbeResult> => {
      const found = library.find(s => s.uri === uri);
      if (!found) throw new CodedError('E_URI_ACCESS');
      return {
        durationSec: found.durationSec,
        width: 1920,
        height: 1080,
        rotation: 0,
        createdAtMs: found.createdAtMs,
        sizeBytes: 1,
        lastModifiedMs: 1,
        displayName: uri,
      };
    }),
    analyzeClip: vi.fn((uri: string): Promise<ClipSignals> => {
      analysed.push(uri);
      const found = library.find(s => s.uri === uri);
      if (!hold) {
        return found
          ? Promise.resolve(found)
          : Promise.reject(new CodedError('E_DECODE'));
      }
      return new Promise((resolve, reject) => {
        pending.push({
          uri,
          finish: () =>
            found ? resolve(found) : reject(new CodedError('E_DECODE')),
          fail: code => reject(new CodedError(code)),
        });
      });
    }),
    cancelAnalysis: vi.fn(),
    getAnalyzerVersion: () => 7,
    onAnalyzeProgress: (handler: (e: AnalyzeProgress) => void) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    errorCodeOf: (error: unknown): StellarMediaErrorCode | null =>
      error instanceof CodedError ? error.code : null,
    getThumbnail: vi.fn(
      async (uri: string, sec: number) => `thumb:${uri}@${sec}`,
    ),
  };
  const progress = (e: AnalyzeProgress): void => listeners.forEach(l => l(e));
  return { media, pending, analysed, progress, listeners };
}

function memoryCache(): AnalysisCache {
  const rows = new Map<string, ClipSignals>();
  return {
    get: async key => rows.get(key) ?? null,
    save: async (key, signals) => void rows.set(key, signals),
    rememberDisplayName: async () => undefined,
    lastDisplayName: async () => null,
  };
}

function memoryRepo(failing = false): ProjectRepository & {
  rows: Map<string, Project>;
} {
  const rows = new Map<string, Project>();
  return {
    rows,
    list: async () => [...rows.values()],
    get: async id => rows.get(id) ?? null,
    save: async project => {
      if (failing) throw new Error('disk full');
      rows.set(project.id, project);
    },
    markExported: async () => undefined,
    remove: async id => void rows.delete(id),
  };
}

function setup(
  library: ClipSignals[],
  opts: {
    hold?: boolean;
    saveFails?: boolean;
    join?: MakingDeps['join'];
  } = {},
) {
  const fake = fakeMedia(library, opts.hold);
  const edit = createEditStore();
  const history = createHistoryStore(edit);
  const repo = memoryRepo(opts.saveFails);
  const projectsStore = createProjectsStore(repo);
  const analysis = createAnalysisService({
    media: fake.media,
    cache: memoryCache(),
  });
  const warn = vi.fn();
  const projects = createProjectService({
    media: fake.media,
    projects: repo,
    analysis,
    edit,
    projectsStore,
    warn,
  });
  const deps: MakingDeps = {
    media: fake.media,
    analysis,
    edit,
    history,
    projects,
    ...(opts.join ? { join: opts.join } : {}),
    now: () => NOW,
  };
  const maker = createVideoMaker(deps);
  return { ...fake, edit, history, repo, maker, warn };
}

/** Lets awaited promises (probe, cache) run (core has no timers). */
async function settle(): Promise<void> {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
}

describe('createVideoMaker', () => {
  it('reads every clip, cuts the edit and saves it', async () => {
    const { maker, edit, history, repo } = setup([
      clip('v:1', 40, 1000),
      clip('v:2', 30, 2000),
    ]);
    history.getState().change(() => undefined); // an older edit's step
    await maker.getState().start(['v:1', 'v:2']);

    const s = maker.getState();
    expect(s.status).toBe('made');
    expect(s.doneCount).toBe(2);
    expect(s.skipped).toBe(0);
    expect(Object.keys(s.read)).toEqual(['0', '1']);
    expect(s.startedAt).toBe(NOW);
    const timeline = edit.getState().timeline;
    expect(timeline?.clips.length).toBeGreaterThan(0);
    // Saved: in the repository, and the edit knows its project.
    expect(s.projectId).not.toBeNull();
    expect(edit.getState().projectId).toBe(s.projectId);
    const saved = repo.rows.get(s.projectId ?? '');
    expect(saved?.sourceUris).toEqual(['v:1', 'v:2']);
    expect(saved?.thumbnailUri).toMatch(/^thumb:v:/);
    expect(history.getState().past).toEqual([]); // a new edit's history
    expect(makingProgress(s)).toBe(1);
  });

  it('leaves out clips that can’t be read and counts them', async () => {
    const { maker, edit } = setup([clip('v:1'), clip('v:3')]);
    await maker.getState().start(['v:1', 'v:2', 'v:3']);
    const s = maker.getState();
    expect(s.status).toBe('made');
    expect(s.skipped).toBe(1);
    expect(s.doneCount).toBe(3);
    expect(Object.keys(s.read)).toEqual(['0', '2']);
    expect(
      new Set(edit.getState().timeline?.clips.map(c => c.uri)),
    ).not.toContain('v:2');
  });

  it('fails when no clip can be read; nothing is saved', async () => {
    const { maker, repo } = setup([]);
    await maker.getState().start(['v:1', 'v:2']);
    expect(maker.getState()).toMatchObject({
      status: 'failed',
      failure: 'noneReadable',
      skipped: 2,
      lastErrorCode: 'E_URI_ACCESS', // probe found no file
      projectId: null,
    });
    expect(repo.rows.size).toBe(0);
  });

  it('fails when the clips hold nothing worth keeping (too short)', async () => {
    const { maker, repo } = setup([clip('v:1', 1), clip('v:2', 1.5)]);
    await maker.getState().start(['v:1', 'v:2']);
    expect(maker.getState()).toMatchObject({
      status: 'failed',
      failure: 'noMoments',
    });
    expect(repo.rows.size).toBe(0);
  });

  it('reads two at once; progress is weighted by length, per clip', async () => {
    const { maker, pending, progress } = setup(
      [clip('v:1', 10), clip('v:2', 30), clip('v:3', 20)],
      { hold: true },
    );
    const done = maker.getState().start(['v:1', 'v:2', 'v:3']);
    await settle();
    expect(maker.getState().durations).toEqual([10, 30, 20]);
    // Two read at once (ANALYSE_AT_ONCE); the third waits.
    expect(pending.map(p => p.uri)).toEqual(['v:1', 'v:2']);
    expect(maker.getState().reading).toEqual({ 0: 0, 1: 0 });
    progress({ uri: 'v:1', progress: 0.5, stage: 'frames' });
    progress({ uri: 'v:2', progress: 0.5, stage: 'frames' });
    progress({ uri: 'v:3', progress: 0.9, stage: 'frames' }); // not being read
    expect(maker.getState().reading).toEqual({ 0: 0.5, 1: 0.5 });
    expect(makingProgress(maker.getState())).toBeCloseTo(20 / 60, 10);

    // v:2 (the bigger one) finishes first; v:3 starts in its place.
    pending[1].finish();
    await settle();
    expect(maker.getState().doneCount).toBe(1);
    expect(maker.getState().reading).toEqual({ 0: 0.5, 2: 0 });
    expect(makingProgress(maker.getState())).toBeCloseTo(35 / 60, 10);

    pending[0].finish();
    pending[2].finish();
    await done;
    expect(maker.getState().status).toBe('made');
    expect(maker.getState().reading).toEqual({});
  });

  it('re-cuts the edit after each clip, so picks show as they come', async () => {
    const { maker, pending, edit } = setup([clip('v:1'), clip('v:2')], {
      hold: true,
    });
    const done = maker.getState().start(['v:1', 'v:2']);
    await settle();
    expect(edit.getState().timeline).toBeNull();
    pending[0].finish();
    await settle();
    const first = edit.getState().timeline;
    expect(first?.clips.every(c => c.uri === 'v:1')).toBe(true);
    pending[1].finish();
    await done;
    expect(edit.getState().signals).toHaveLength(2);
  });

  it('shows the edit once the first video gives clips, while the others are read', async () => {
    const { maker, pending, edit } = setup([clip('v:1'), clip('v:2')], {
      hold: true,
    });
    const done = maker.getState().start(['v:1', 'v:2']);
    await settle();
    expect(maker.getState().shown).toBe(false);
    pending[0].finish();
    await settle();
    expect(maker.getState()).toMatchObject({ shown: true, status: 'reading' });
    // Nobody changed it: the next video re-cuts the whole edit.
    pending[1].finish();
    await done;
    expect(edit.getState().timeline?.clips.some(c => c.uri === 'v:2')).toBe(
      true,
    );
    expect(maker.getState().status).toBe('made');
  });

  it('once the user changed the shown edit, later videos join it in place', async () => {
    const join = vi.fn();
    const { maker, pending, edit } = setup([clip('v:1'), clip('v:2')], {
      hold: true,
      join,
    });
    const done = maker.getState().start(['v:1', 'v:2']);
    await settle();
    pending[0].finish();
    await settle();
    edit.getState().setAspect('1:1'); // the user's change
    const changed = edit.getState().timeline;
    pending[1].finish();
    await done;
    expect(join).toHaveBeenCalledTimes(1);
    expect(join.mock.calls[0][0].uri).toBe('v:2');
    // Not re-cut: the user's edit is untouched by the run.
    expect(edit.getState().timeline).toBe(changed);
    expect(maker.getState().status).toBe('made');
  });

  it('keeps the host’s shape through every re-cut', async () => {
    const { maker, pending, edit } = setup([clip('v:1'), clip('v:2')], {
      hold: true,
    });
    const done = maker.getState().start(['v:1', 'v:2'], { aspect: '1:1' });
    await settle();
    pending[0].finish();
    await settle();
    expect(edit.getState().timeline?.aspect).toBe('1:1');
    pending[1].finish();
    await done;
    expect(edit.getState().timeline?.aspect).toBe('1:1');
  });

  it('cancel stops reading: nothing more is read or saved', async () => {
    const { maker, pending, media, repo, analysed } = setup(
      [clip('v:1'), clip('v:2')],
      { hold: true },
    );
    const done = maker.getState().start(['v:1', 'v:2']);
    await settle();
    maker.getState().cancel();
    expect(media.cancelAnalysis).toHaveBeenCalled();
    expect(maker.getState().status).toBe('cancelled');
    // How the engine answers a cancel: every analysis running (two at once).
    pending.forEach(p => p.fail('E_CANCELLED'));
    await done;
    expect(maker.getState().status).toBe('cancelled');
    expect(analysed).toEqual(['v:1', 'v:2']);
    expect(repo.rows.size).toBe(0);
  });

  it('a cancel from elsewhere (E_CANCELLED) ends as cancelled', async () => {
    const { maker, pending } = setup([clip('v:1')], { hold: true });
    const done = maker.getState().start(['v:1']);
    await settle();
    pending[0].fail('E_CANCELLED');
    await done;
    expect(maker.getState().status).toBe('cancelled');
  });

  it('clips read before come from the cache (no second analysis)', async () => {
    const { maker, analysed } = setup([clip('v:1'), clip('v:2')]);
    await maker.getState().start(['v:1', 'v:2']);
    await maker.getState().start(['v:2', 'v:1']);
    expect(analysed).toEqual(['v:1', 'v:2']);
    expect(maker.getState().status).toBe('made');
  });

  it('a new start replaces a running one; the old run’s results are ignored', async () => {
    const { maker, pending, edit, media } = setup([clip('v:1'), clip('v:2')], {
      hold: true,
    });
    const first = maker.getState().start(['v:1']);
    await settle();
    const second = maker.getState().start(['v:2']);
    expect(media.cancelAnalysis).toHaveBeenCalled();
    await settle();
    pending[0].finish(); // the old run's clip
    await first;
    // Nothing of it reached the new edit or the new run's rows.
    expect(edit.getState().signals).toEqual([]);
    expect(maker.getState().read).toEqual({});
    expect(maker.getState().status).toBe('reading');
    pending[1].finish();
    await second;
    expect(maker.getState().uris).toEqual(['v:2']);
    expect(edit.getState().signals.map(s => s.uri)).toEqual(['v:2']);
  });

  it('a failed save still makes the edit (it just isn’t in Recent edits)', async () => {
    const { maker, edit, warn } = setup([clip('v:1'), clip('v:2')], {
      saveFails: true,
    });
    await maker.getState().start(['v:1', 'v:2']);
    expect(maker.getState()).toMatchObject({
      status: 'made',
      projectId: null,
    });
    expect(edit.getState().timeline?.clips.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalled();
  });

  it('starts a long video when asked', async () => {
    const { maker, edit } = setup([clip('v:1'), clip('v:2')]);
    await maker.getState().start(['v:1', 'v:2'], { mode: 'long' });
    expect(edit.getState().mode).toBe('long');
    expect(maker.getState().status).toBe('made');
  });

  it('keeps the order it was given when asked (web Chosen clips)', async () => {
    // Filmed v:1 first, but handed over v:2 first.
    const { maker, edit } = setup([
      clip('v:1', 40, 1000),
      clip('v:2', 40, 2000),
    ]);
    await maker.getState().start(['v:2', 'v:1'], { order: 'given' });
    const uris = edit.getState().timeline?.clips.map(c => c.uri) ?? [];
    expect(uris[0]).toBe('v:2');
    expect(edit.getState().timeline?.clipOrder).toBe('given');

    await maker.getState().start(['v:2', 'v:1']); // by date
    expect(edit.getState().timeline?.clips[0].uri).toBe('v:1');
  });

  it('takes a video handed in while it reads, in the host’s order', async () => {
    const { maker, edit, pending } = setup(
      [clip('v:1', 40, 1000), clip('v:2', 40, 2000)],
      { hold: true },
    );
    const rank: Record<string, number> = { 'v:2': 0, 'v:1': 1 };
    const run = maker
      .getState()
      .start(['v:1'], { order: 'given', rankOf: uri => rank[uri] ?? 0 });
    await settle();
    expect(maker.getState().add('v:2')).toBe(true);
    expect(maker.getState().add('v:2')).toBe(false); // already in: not twice
    expect(maker.getState().uris).toEqual(['v:1', 'v:2']);
    pending.shift()?.finish();
    await settle();
    pending.shift()?.finish();
    await run;
    expect(maker.getState().status).toBe('made');
    expect(edit.getState().timeline?.clips[0].uri).toBe('v:2');
    expect(maker.getState().add('v:3')).toBe(false); // the run is over
  });

  it('cancel does nothing when nothing is running', () => {
    const { maker, media } = setup([]);
    maker.getState().cancel();
    expect(maker.getState().status).toBe('idle');
    expect(media.cancelAnalysis).not.toHaveBeenCalled();
  });
});

import { makeSignals } from '../../engine/__fixtures__/signals';
import type { ProjectRepository } from '../../ports/storage';
import type { Project } from '../../types/project';
import { createEditStore } from '../editStore';
import { createProjectsStore, storageErrorCode } from '../projectsStore';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 27, 15, 0).getTime();

/** In-memory repository with the SQLite rules (save keeps exportedAt). */
function memoryRepo(): ProjectRepository & { rows: Map<string, Project> } {
  const rows = new Map<string, Project>();
  return {
    rows,
    async list() {
      return [...rows.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async get(id) {
      return rows.get(id) ?? null;
    },
    async save(project) {
      const old = rows.get(project.id);
      rows.set(project.id, { ...project, exportedAt: old?.exportedAt });
    },
    async markExported(id, at) {
      const old = rows.get(id);
      if (old) rows.set(id, { ...old, exportedAt: at });
    },
    async remove(id) {
      rows.delete(id);
    },
  };
}

/** A real project: an auto edit of one synthetic clip. */
function project(id: string, title: string, updatedAt: number): Project {
  const edit = createEditStore();
  const signals = makeSignals({ uri: `clip://${id}`, durationSec: 30 });
  edit.getState().startNew([signals.uri]);
  edit.getState().setSignals([signals]);
  const timeline = edit.getState().timeline!;
  return {
    id,
    title,
    createdAt: updatedAt,
    updatedAt,
    sourceUris: [signals.uri],
    preset: 'action',
    timeline,
    thumbnailUri: `thumb:${id}`,
  };
}

async function setup() {
  const repo = memoryRepo();
  repo.rows.set('old', project('old', 'Park run', NOW - 3 * DAY));
  repo.rows.set('new', project('new', 'Coast weekend', NOW - DAY));
  await repo.markExported('old', NOW - 2 * DAY);
  const store = createProjectsStore(repo);
  await store.getState().refresh();
  return { repo, store };
}

describe('projects store', () => {
  it('lists the newest first', async () => {
    const { store } = await setup();
    expect(store.getState().recent.map(p => p.id)).toEqual(['new', 'old']);
    expect(store.getState().loaded).toBe(true);
    expect(store.getState().loadError).toBeNull();
  });

  it('renames in place and keeps Exported', async () => {
    const { store, repo } = await setup();
    expect(await store.getState().rename('old', '  Park   run 2  ')).toBe(true);
    expect(store.getState().recent.map(p => [p.id, p.title])).toEqual([
      ['new', 'Coast weekend'],
      ['old', 'Park run 2'],
    ]);
    expect(repo.rows.get('old')?.title).toBe('Park run 2');
    expect(repo.rows.get('old')?.exportedAt).toBe(NOW - 2 * DAY);
  });

  it('refuses an empty title and an unknown edit', async () => {
    const { store } = await setup();
    expect(await store.getState().rename('old', '   ')).toBe(false);
    expect(await store.getState().rename('nope', 'x')).toBe(false);
    expect(store.getState().recent[1].title).toBe('Park run');
  });

  it('duplicates as a new draft at the top', async () => {
    const { store, repo } = await setup();
    const copy = await store.getState().duplicate('old', NOW);
    expect(copy?.title).toBe('Park run copy');
    expect(copy?.id).not.toBe('old');
    expect(copy?.exportedAt).toBeUndefined();
    expect(copy?.timeline).toEqual(repo.rows.get('old')?.timeline);
    expect(store.getState().recent.map(p => p.id)).toEqual([
      copy!.id,
      'new',
      'old',
    ]);
    expect(repo.rows.has(copy!.id)).toBe(true);
  });

  it('keeps the storage error code when the list can’t be read', async () => {
    const repo = memoryRepo();
    repo.list = async () => {
      throw Object.assign(new Error('blocked'), { code: 'IDB_OPEN_BLOCKED' });
    };
    const store = createProjectsStore(repo);
    await expect(store.getState().refresh()).rejects.toThrow('blocked');
    expect(store.getState().loadError).toBe('IDB_OPEN_BLOCKED');
    expect(store.getState().loaded).toBe(false);
  });
});

describe('storageErrorCode', () => {
  it('reads the code, or says UNKNOWN', () => {
    expect(storageErrorCode({ code: 'IDB_UNAVAILABLE' })).toBe(
      'IDB_UNAVAILABLE',
    );
    expect(storageErrorCode(new Error('x'))).toBe('UNKNOWN');
    expect(storageErrorCode(null)).toBe('UNKNOWN');
  });
});

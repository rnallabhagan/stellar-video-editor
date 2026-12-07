import { makeSignals } from '../../engine/__fixtures__/signals';
import type { ProjectRepository } from '../../ports/storage';
import { createEditStore } from '../../state/editStore';
import { createProjectsStore } from '../../state/projectsStore';
import type { Project } from '../../types/project';
import { createProjectService } from '../projects';

const NOW = new Date(2026, 10, 27, 15, 0).getTime();

/** An in-memory repository that behaves like the SQLite one. */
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

const footage = [0, 1].map(i =>
  makeSignals({
    uri: `clip://${i}`,
    durationSec: 40,
    createdAtMs: i * 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
  }),
);

function setup(
  opts: { reachable?: (uri: string) => boolean; thumbnailFails?: boolean } = {},
) {
  const edit = createEditStore();
  const projects = memoryRepo();
  const projectsStore = createProjectsStore(projects);
  const warn = vi.fn();
  const getThumbnail = vi.fn(async (uri: string, sec: number) => {
    if (opts.thumbnailFails) throw new Error('E_DECODE');
    return `thumb:${uri}@${sec.toFixed(1)}`;
  });
  const service = createProjectService({
    media: { getThumbnail },
    projects,
    analysis: {
      checkSource: async uri =>
        opts.reachable && !opts.reachable(uri)
          ? { reachable: false, signals: null }
          : {
              reachable: true,
              signals: footage.find(s => s.uri === uri) ?? null,
            },
    },
    edit,
    projectsStore,
    warn,
  });
  edit.getState().startNew(footage.map(s => s.uri));
  edit.getState().setSignals(footage);
  return { edit, projects, projectsStore, service, warn, getThumbnail };
}

describe('saveCurrentEdit', () => {
  it('saves a new edit with a dated title and a thumbnail', async () => {
    const { service, projects, edit, projectsStore } = setup();
    const saved = await service.saveCurrentEdit(NOW);
    expect(saved?.title).toBe('Nov 27 edit');
    expect(saved?.thumbnailUri).toMatch(/^thumb:clip:\/\//);
    expect(projects.rows.get(saved!.id)?.sourceUris).toEqual([
      'clip://0',
      'clip://1',
    ]);
    // The edit now knows it's saved; the next save updates the same project.
    expect(edit.getState().projectId).toBe(saved!.id);
    await service.saveCurrentEdit(NOW + 1000);
    expect(projects.rows.size).toBe(1);
    expect(projectsStore.getState().recent.map(p => p.id)).toEqual([saved!.id]);
  });

  it('saves without a thumbnail when the frame can’t be read', async () => {
    const { service } = setup({ thumbnailFails: true });
    expect((await service.saveCurrentEdit(NOW))?.thumbnailUri).toBeUndefined();
  });

  it('has nothing to save before the edit exists', async () => {
    const { service, edit } = setup();
    edit.getState().startNew([]);
    expect(await service.saveCurrentEdit(NOW)).toBeNull();
  });
});

describe('markCurrentEditExported', () => {
  it('saves an unsaved edit first, then marks it exported', async () => {
    const { service, projects, edit } = setup();
    await service.markCurrentEditExported(NOW);
    const id = edit.getState().projectId!;
    expect(projects.rows.get(id)?.exportedAt).toBe(NOW);
  });

  it('logs instead of throwing when storage fails', async () => {
    const { service, projects, warn } = setup();
    projects.save = async () => {
      throw new Error('disk full');
    };
    await expect(service.markCurrentEditExported(NOW)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Marking the edit exported failed',
      expect.any(Error),
    );
  });
});

describe('openSavedProject', () => {
  it('reopens a saved edit and lists videos that are gone', async () => {
    const first = setup();
    const saved = (await first.service.saveCurrentEdit(NOW))!;
    // A fresh session where clip://1 can no longer be reached.
    const later = setup({ reachable: uri => uri !== 'clip://1' });
    later.projects.rows.set(saved.id, saved);
    expect((await later.service.openSavedProject(saved.id))?.id).toBe(saved.id);
    expect(later.edit.getState().projectId).toBe(saved.id);
    // The sources are checked in the background, after the edit opens.
    await vi.waitFor(() =>
      expect(later.edit.getState().signals).toHaveLength(1),
    );
    expect(later.edit.getState().missing).toEqual(['clip://1']);
    // The check never re-makes the edit, so hand edits stay.
    expect(later.edit.getState().timeline).toEqual(saved.timeline);
  });

  it('is null for an unknown id', async () => {
    const { service } = setup();
    expect(await service.openSavedProject('nope')).toBeNull();
  });
});

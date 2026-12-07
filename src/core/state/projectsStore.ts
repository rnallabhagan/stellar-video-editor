import { createStore, type StoreApi } from 'zustand/vanilla';

import type { ProjectRepository } from '../ports/storage';
import type { Project } from '../types/project';
import { cleanTitle, copyTitle, newProjectId } from '../utils/projectText';

export type ProjectsState = {
  /** Most recently changed first. */
  recent: Project[];
  loaded: boolean;
  /**
   * Why the last refresh failed (the storage error's code, e.g.
   * IDB_OPEN_BLOCKED), or null. Home shows it with a real retry.
   */
  loadError: string | null;
  /** Reads the list again; rejects (and sets loadError) if storage fails. */
  refresh: () => Promise<void>;
  /** Saves the project and moves it to the top of the list. */
  upsert: (project: Project) => Promise<void>;
  /** The edit was saved as a video: it is no longer a draft. */
  markExported: (id: string, at: number) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /**
   * Renames an edit (Home tile menu). Its place in the list and its
   * Exported state stay. false when the title is empty or the edit is gone.
   */
  rename: (id: string, title: string) => Promise<boolean>;
  /** A new draft with the same clips and timeline, at the top of the list. */
  duplicate: (id: string, now?: number) => Promise<Project | null>;
};

/** The code a storage error carries (e.g. IDB_OPEN_BLOCKED), or UNKNOWN. */
export function storageErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { code: unknown };
    if (typeof code === 'string' && code !== '') return code;
  }
  return 'UNKNOWN';
}

export type ProjectsStoreApi = StoreApi<ProjectsState>;

/** Saved projects (§7) for the Recent edits list, kept in [repo]. */
export function createProjectsStore(repo: ProjectRepository): ProjectsStoreApi {
  return createStore<ProjectsState>()((set, get) => ({
    recent: [],
    loaded: false,
    loadError: null,
    refresh: async () => {
      try {
        set({ recent: await repo.list(), loaded: true, loadError: null });
      } catch (error) {
        set({ loadError: storageErrorCode(error) });
        throw error;
      }
    },
    upsert: async project => {
      await repo.save(project);
      set(s => {
        // Storage keeps exportedAt across saves; so does the list.
        const old = s.recent.find(p => p.id === project.id);
        const saved =
          old?.exportedAt !== undefined && project.exportedAt === undefined
            ? { ...project, exportedAt: old.exportedAt }
            : project;
        return {
          recent: [saved, ...s.recent.filter(p => p.id !== project.id)],
        };
      });
    },
    markExported: async (id, at) => {
      await repo.markExported(id, at);
      set(s => ({
        recent: s.recent.map(p => (p.id === id ? { ...p, exportedAt: at } : p)),
      }));
    },
    remove: async id => {
      await repo.remove(id);
      set(s => ({ recent: s.recent.filter(p => p.id !== id) }));
    },
    rename: async (id, input) => {
      const title = cleanTitle(input);
      const project = get().recent.find(p => p.id === id);
      if (!title || !project) return false;
      if (title === project.title) return true;
      const renamed = { ...project, title };
      await repo.save(renamed);
      set(s => ({ recent: s.recent.map(p => (p.id === id ? renamed : p)) }));
      return true;
    },
    duplicate: async (id, now = Date.now()) => {
      const project = get().recent.find(p => p.id === id);
      if (!project) return null;
      const copy: Project = {
        id: newProjectId(now),
        title: copyTitle(project.title),
        createdAt: now,
        updatedAt: now,
        sourceUris: [...project.sourceUris],
        preset: project.preset,
        timeline: project.timeline,
        ...(project.thumbnailUri ? { thumbnailUri: project.thumbnailUri } : {}),
      };
      await repo.save(copy);
      set(s => ({ recent: [copy, ...s.recent] }));
      return copy;
    },
  }));
}

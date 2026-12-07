import type {
  AnalysisCache,
  ProjectRepository,
  SettingsRepository,
} from 'stellar-core/ports/storage';
import type { Project } from 'stellar-core/types/project';
import type { ClipSignals } from 'stellar-core/types/signals';

/**
 * Storage that lasts one mount. The editor makes one edit for the host and
 * hands back a video; nothing about the edit is kept in the host's origin.
 */
export function createMemoryProjects(): ProjectRepository {
  const projects = new Map<string, Project>();
  return {
    async list(limit = 20) {
      return [...projects.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, limit);
    },
    async get(id) {
      return projects.get(id) ?? null;
    },
    async save(project) {
      const old = projects.get(project.id);
      // Exported stays set across later saves, as in a real repository.
      projects.set(project.id, {
        ...project,
        exportedAt: project.exportedAt ?? old?.exportedAt,
      });
    },
    async markExported(id, exportedAt) {
      const project = projects.get(id);
      if (project) projects.set(id, { ...project, exportedAt });
    },
    async remove(id) {
      projects.delete(id);
    },
  };
}

/** Settings seeded from the host's config, changed for this mount only. */
export function createMemorySettings(
  seed: Readonly<Record<string, string>> = {},
): SettingsRepository {
  const values = new Map(Object.entries(seed));
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
}

/** The analysis cache when IndexedDB can't be used (private windows, site data off). */
export function createMemoryAnalysisCache(): AnalysisCache {
  const entries = new Map<
    string,
    { signals: ClipSignals; displayName: string | null }
  >();
  return {
    async get(key) {
      return entries.get(key)?.signals ?? null;
    },
    async save(key, signals, displayName) {
      entries.set(key, { signals, displayName });
    },
    async rememberDisplayName(key, displayName) {
      const entry = entries.get(key);
      if (entry && displayName && !entry.displayName) {
        entries.set(key, { ...entry, displayName });
      }
    },
    async lastDisplayName(uri) {
      let name: string | null = null;
      for (const entry of entries.values()) {
        if (entry.signals.uri === uri && entry.displayName) {
          name = entry.displayName;
        }
      }
      return name;
    },
  };
}

/**
 * The IndexedDB cache, falling back to memory for good once IndexedDB
 * fails (blocked, full, unavailable): analysis must never fail for storage.
 */
export function withMemoryFallback(primary: AnalysisCache): AnalysisCache {
  const memory = createMemoryAnalysisCache();
  let usePrimary = true;
  const run = async <T>(
    onPrimary: () => Promise<T>,
    onMemory: () => Promise<T>,
  ): Promise<T> => {
    if (usePrimary) {
      try {
        return await onPrimary();
      } catch {
        usePrimary = false;
      }
    }
    return onMemory();
  };
  return {
    get: key =>
      run(
        () => primary.get(key),
        () => memory.get(key),
      ),
    save: (key, signals, name) =>
      run(
        () => primary.save(key, signals, name),
        () => memory.save(key, signals, name),
      ),
    rememberDisplayName: (key, name) =>
      run(
        () => primary.rememberDisplayName(key, name),
        () => memory.rememberDisplayName(key, name),
      ),
    lastDisplayName: uri =>
      run(
        () => primary.lastDisplayName(uri),
        () => memory.lastDisplayName(uri),
      ),
  };
}

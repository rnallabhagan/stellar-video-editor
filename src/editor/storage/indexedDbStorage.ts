import { upgradeTimeline } from 'stellar-core/engine/upgradeTimeline';
import type {
  AnalysisCache,
  ProjectRepository,
  SettingsRepository,
} from 'stellar-core/ports/storage';
import type { Project } from 'stellar-core/types/project';
import type { ClipSignals } from 'stellar-core/types/signals';
import {
  STORES,
  inTransaction,
  requestResult,
  type DbConnection,
} from './database';

/**
 * The web's storage adapters: stellar-core's storage ports on IndexedDB.
 * Same rules as the phone's SQLite repos (apps/mobile/src/db/repos).
 */

/** How many edits Recent edits lists (same as the phone). */
const DEFAULT_LIMIT = 20;

/** Old projects were saved as timeline v1; upgrade in memory (§14b). */
function fromRecord(record: Project): Project {
  return { ...record, timeline: upgradeTimeline(record.timeline) };
}

export function createIndexedDbProjects(
  connection: DbConnection,
): ProjectRepository {
  return {
    list(limit = DEFAULT_LIMIT) {
      return inTransaction(connection, STORES.projects, 'readonly', tx => {
        const index = tx.objectStore(STORES.projects).index('updatedAt');
        const request = index.openCursor(null, 'prev');
        const found: Project[] = [];
        return new Promise<Project[]>((resolve, reject) => {
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor || found.length >= limit) {
              resolve(found);
              return;
            }
            found.push(fromRecord(cursor.value as Project));
            cursor.continue();
          };
        });
      });
    },

    async get(id) {
      const record = await inTransaction(
        connection,
        STORES.projects,
        'readonly',
        tx =>
          requestResult<Project | undefined>(
            tx.objectStore(STORES.projects).get(id),
          ),
      );
      return record ? fromRecord(record) : null;
    },

    save(project) {
      // A save after an export never turns the edit back into a draft: only
      // markExported sets exportedAt.
      return inTransaction(
        connection,
        STORES.projects,
        'readwrite',
        async tx => {
          const store = tx.objectStore(STORES.projects);
          const old = await requestResult<Project | undefined>(
            store.get(project.id),
          );
          const fields: Project = { ...project };
          delete fields.exportedAt;
          const record: Project =
            old?.exportedAt === undefined
              ? fields
              : { ...fields, exportedAt: old.exportedAt };
          await requestResult(store.put(record));
        },
      );
    },

    markExported(id, exportedAt) {
      return inTransaction(
        connection,
        STORES.projects,
        'readwrite',
        async tx => {
          const store = tx.objectStore(STORES.projects);
          const old = await requestResult<Project | undefined>(store.get(id));
          if (old) await requestResult(store.put({ ...old, exportedAt }));
        },
      );
    },

    remove(id) {
      return inTransaction(
        connection,
        STORES.projects,
        'readwrite',
        async tx => {
          await requestResult(tx.objectStore(STORES.projects).delete(id));
        },
      );
    },
  };
}

type AnalysisRecord = {
  key: string;
  uri: string;
  signals: ClipSignals;
  createdAt: number;
  displayName: string | null;
};

export function createIndexedDbAnalysisCache(
  connection: DbConnection,
  now: () => number = Date.now,
): AnalysisCache {
  return {
    async get(key) {
      const record = await inTransaction(
        connection,
        STORES.analyses,
        'readonly',
        tx =>
          requestResult<AnalysisRecord | undefined>(
            tx.objectStore(STORES.analyses).get(key),
          ),
      );
      return record?.signals ?? null;
    },

    save(key, signals, displayName) {
      const record: AnalysisRecord = {
        key,
        uri: signals.uri,
        signals,
        createdAt: now(),
        displayName,
      };
      return inTransaction(
        connection,
        STORES.analyses,
        'readwrite',
        async tx => {
          await requestResult(tx.objectStore(STORES.analyses).put(record));
        },
      );
    },

    rememberDisplayName(key, displayName) {
      if (!displayName) return Promise.resolve();
      return inTransaction(
        connection,
        STORES.analyses,
        'readwrite',
        async tx => {
          const store = tx.objectStore(STORES.analyses);
          const old = await requestResult<AnalysisRecord | undefined>(
            store.get(key),
          );
          if (old && !old.displayName) {
            await requestResult(store.put({ ...old, displayName }));
          }
        },
      );
    },

    async lastDisplayName(uri) {
      const records = await inTransaction(
        connection,
        STORES.analyses,
        'readonly',
        tx =>
          requestResult<AnalysisRecord[]>(
            tx.objectStore(STORES.analyses).index('uri').getAll(uri),
          ),
      );
      const named = records
        .filter(r => r.displayName)
        .sort((a, b) => b.createdAt - a.createdAt);
      return named[0]?.displayName ?? null;
    },
  };
}

type SettingRecord = { key: string; value: string };

export function createIndexedDbSettings(
  connection: DbConnection,
): SettingsRepository {
  return {
    async get(key) {
      const record = await inTransaction(
        connection,
        STORES.settings,
        'readonly',
        tx =>
          requestResult<SettingRecord | undefined>(
            tx.objectStore(STORES.settings).get(key),
          ),
      );
      return record?.value ?? null;
    },

    set(key, value) {
      return inTransaction(
        connection,
        STORES.settings,
        'readwrite',
        async tx => {
          await requestResult(
            tx.objectStore(STORES.settings).put({ key, value }),
          );
        },
      );
    },
  };
}

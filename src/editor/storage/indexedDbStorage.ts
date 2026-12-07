import type { AnalysisCache } from 'stellar-core/ports/storage';
import type { ClipSignals } from 'stellar-core/types/signals';
import {
  STORES,
  inTransaction,
  requestResult,
  type DbConnection,
} from './database';

/** Analyses kept at most; the oldest go first (each is tens of kB). */
export const MAX_ANALYSES = 200;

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
  maxEntries: number = MAX_ANALYSES,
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
          const store = tx.objectStore(STORES.analyses);
          await requestResult(store.put(record));
          const extra = (await requestResult(store.count())) - maxEntries;
          if (extra > 0) {
            const oldest = await requestResult(
              store.index('createdAt').getAllKeys(null, extra),
            );
            for (const old of oldest) await requestResult(store.delete(old));
          }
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

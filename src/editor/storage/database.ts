/**
 * The web app's database: IndexedDB in this browser, nothing leaves it.
 * Same records as the phone's SQLite (CLAUDE.md §7), one object store per
 * table. Schema changes are migrations applied in order, like
 * apps/mobile/src/db/migrations.ts: never edit one that has shipped, add a
 * new one.
 */

export const DB_NAME = 'stellar';

export const STORES = {
  projects: 'projects',
  analyses: 'analyses',
  settings: 'settings',
  media: 'media',
} as const;

type Migration = (db: IDBDatabase) => void;

const MIGRATIONS: readonly Migration[] = [
  // 1 — projects (newest first via updatedAt), analysis cache, settings
  db => {
    const projects = db.createObjectStore(STORES.projects, { keyPath: 'id' });
    projects.createIndex('updatedAt', 'updatedAt');
    const analyses = db.createObjectStore(STORES.analyses, { keyPath: 'key' });
    analyses.createIndex('uri', 'uri');
    db.createObjectStore(STORES.settings, { keyPath: 'key' });
  },
  // 2 — picked videos (media library): name, size, date and, where the
  // browser gives one, the file handle that reopens it after a reload
  db => {
    db.createObjectStore(STORES.media, { keyPath: 'id' });
  },
];

export const DB_VERSION = MIGRATIONS.length;

/**
 * Why storage can't be used:
 * - IDB_UNAVAILABLE: this browser has no IndexedDB
 * - IDB_OPEN_BLOCKED: the browser refused it (private window, site data off)
 * - IDB_UPGRADE_BLOCKED: another tab still has an older version open
 * - IDB_FAILED: a read or write failed (e.g. the disk is full)
 */
export type StorageErrorCode =
  | 'IDB_UNAVAILABLE'
  | 'IDB_OPEN_BLOCKED'
  | 'IDB_UPGRADE_BLOCKED'
  | 'IDB_FAILED';

export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'StorageError';
    this.code = code;
  }
}

/** Opens (and if needed upgrades) the database. */
export function openStellarDb(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  name: string = DB_NAME,
): Promise<IDBDatabase> {
  if (!factory) {
    return Promise.reject(
      new StorageError('IDB_UNAVAILABLE', 'This browser has no IndexedDB.'),
    );
  }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, DB_VERSION);
    } catch (error) {
      reject(new StorageError('IDB_OPEN_BLOCKED', 'Storage refused.', error));
      return;
    }
    request.onupgradeneeded = event => {
      const db = request.result;
      for (let v = event.oldVersion; v < DB_VERSION; v += 1) MIGRATIONS[v](db);
    };
    request.onblocked = () =>
      reject(
        new StorageError(
          'IDB_UPGRADE_BLOCKED',
          'Another tab has an older version of the app open.',
        ),
      );
    request.onerror = () =>
      reject(
        new StorageError('IDB_OPEN_BLOCKED', 'Storage refused.', request.error),
      );
    request.onsuccess = () => {
      const db = request.result;
      // A newer version opened in another tab: step aside so it can upgrade.
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/**
 * One shared connection. A failed open isn't kept, so the next use (Try
 * again) really opens the database again.
 */
export interface DbConnection {
  get(): Promise<IDBDatabase>;
}

export function createDbConnection(
  open: () => Promise<IDBDatabase> = () => openStellarDb(),
): DbConnection {
  let pending: Promise<IDBDatabase> | null = null;
  return {
    get() {
      if (!pending) {
        pending = open().catch((error: unknown) => {
          pending = null;
          throw error;
        });
      }
      return pending;
    },
  };
}

/** An IDBRequest as a promise. */
export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new StorageError('IDB_FAILED', 'Storage failed.', request.error));
  });
}

/**
 * Runs [work] in one transaction and resolves with its result once the
 * transaction has committed (so the write is really stored).
 */
export async function inTransaction<T>(
  connection: DbConnection,
  stores: string | string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const db = await connection.get();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    const fail = (): void =>
      reject(new StorageError('IDB_FAILED', 'Storage failed.', tx.error));
    tx.onerror = fail;
    tx.onabort = fail;
  });
  try {
    const result = await work(tx);
    await done;
    return result;
  } catch (error) {
    // Undo any partial writes; the abort itself is already reported.
    done.catch(() => undefined);
    try {
      tx.abort();
    } catch {
      // Already finished or aborted.
    }
    throw error;
  }
}

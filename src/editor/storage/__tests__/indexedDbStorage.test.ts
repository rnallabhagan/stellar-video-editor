import { IDBFactory } from 'fake-indexeddb';
import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import {
  DB_NAME,
  StorageError,
  createDbConnection,
  openStellarDb,
} from '../database';
import { createIndexedDbAnalysisCache } from '../indexedDbStorage';

/** A fresh, empty browser database for each test. */
function connection(): ReturnType<typeof createDbConnection> {
  const factory = new IDBFactory();
  return createDbConnection(() => openStellarDb(factory));
}

describe('IndexedDB analysis cache', () => {
  it('stores signals by key and remembers names', async () => {
    let clock = 1;
    const cache = createIndexedDbAnalysisCache(connection(), () => clock++);
    const signals = makeSignals({ uri: 'clip://1' });
    expect(await cache.get('k1')).toBeNull();
    await cache.save('k1', signals, null);
    expect(await cache.get('k1')).toEqual(signals);
    await cache.rememberDisplayName('k1', 'beach.mp4');
    await cache.save('k2', signals, 'beach-2.mp4');
    expect(await cache.lastDisplayName('clip://1')).toBe('beach-2.mp4');
    expect(await cache.lastDisplayName('clip://other')).toBeNull();
  });

  it('keeps at most the newest entries', async () => {
    let clock = 1;
    const cache = createIndexedDbAnalysisCache(connection(), () => clock++, 2);
    for (const key of ['a', 'b', 'c']) {
      await cache.save(key, makeSignals({ uri: `clip://${key}` }), null);
    }
    expect(await cache.get('a')).toBeNull();
    expect(await cache.get('b')).not.toBeNull();
    expect(await cache.get('c')).not.toBeNull();
  });
});

describe('opening the database', () => {
  it('says when the browser has no IndexedDB', async () => {
    await expect(openStellarDb(undefined)).rejects.toMatchObject({
      code: 'IDB_UNAVAILABLE',
    });
  });

  it('turns a refused open into IDB_OPEN_BLOCKED', async () => {
    const refusing = {
      open: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    } as unknown as IDBFactory;
    const error = await openStellarDb(refusing).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StorageError);
    expect(error).toMatchObject({ code: 'IDB_OPEN_BLOCKED' });
  });

  it('really opens again after a failure (Try again)', async () => {
    const factory = new IDBFactory();
    let attempts = 0;
    const conn = createDbConnection(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new StorageError('IDB_OPEN_BLOCKED', 'no'))
        : openStellarDb(factory, DB_NAME);
    });
    await expect(conn.get()).rejects.toMatchObject({
      code: 'IDB_OPEN_BLOCKED',
    });
    await expect(conn.get()).resolves.toBeDefined();
    await conn.get();
    expect(attempts).toBe(2);
  });
});

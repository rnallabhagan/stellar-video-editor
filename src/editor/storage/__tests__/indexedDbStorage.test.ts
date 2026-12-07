import { IDBFactory } from 'fake-indexeddb';
import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import { createEditStore } from 'stellar-core/state/editStore';
import type { Project } from 'stellar-core/types/project';
import {
  DB_NAME,
  StorageError,
  createDbConnection,
  openStellarDb,
} from '../database';
import {
  createIndexedDbAnalysisCache,
  createIndexedDbProjects,
  createIndexedDbSettings,
} from '../indexedDbStorage';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 27, 15, 0).getTime();

/** A fresh, empty browser database for each test. */
function connection(): ReturnType<typeof createDbConnection> {
  const factory = new IDBFactory();
  return createDbConnection(() => openStellarDb(factory));
}

/** A real project: the auto edit of one synthetic clip. */
function project(id: string, updatedAt: number): Project {
  const edit = createEditStore();
  const signals = makeSignals({ uri: `clip://${id}`, durationSec: 30 });
  edit.getState().startNew([signals.uri]);
  edit.getState().setSignals([signals]);
  const { timeline } = edit.getState();
  if (!timeline) throw new Error('The engine made no timeline.');
  return {
    id,
    title: `Edit ${id}`,
    createdAt: updatedAt,
    updatedAt,
    sourceUris: [signals.uri],
    preset: 'action',
    timeline,
  };
}

describe('IndexedDB projects', () => {
  it('lists the newest first, up to the limit', async () => {
    const repo = createIndexedDbProjects(connection());
    for (const [id, age] of [
      ['a', 3],
      ['b', 1],
      ['c', 2],
    ] as const) {
      await repo.save(project(id, NOW - age * DAY));
    }
    expect((await repo.list()).map(p => p.id)).toEqual(['b', 'c', 'a']);
    expect((await repo.list(2)).map(p => p.id)).toEqual(['b', 'c']);
  });

  it('round-trips a project, timeline included', async () => {
    const repo = createIndexedDbProjects(connection());
    const saved = project('a', NOW);
    await repo.save(saved);
    expect(await repo.get('a')).toEqual(saved);
    expect(await repo.get('missing')).toBeNull();
  });

  it('keeps Exported across later saves', async () => {
    const repo = createIndexedDbProjects(connection());
    await repo.save(project('a', NOW));
    await repo.markExported('a', NOW + 1);
    await repo.save({ ...project('a', NOW + 2), title: 'Renamed' });
    const back = await repo.get('a');
    expect(back?.title).toBe('Renamed');
    expect(back?.exportedAt).toBe(NOW + 1);
  });

  it('removes a project', async () => {
    const repo = createIndexedDbProjects(connection());
    await repo.save(project('a', NOW));
    await repo.remove('a');
    expect(await repo.list()).toEqual([]);
  });

  it('upgrades an old v1 timeline on read', async () => {
    const conn = connection();
    const repo = createIndexedDbProjects(conn);
    const v1 = project('old', NOW);
    // Write an old-shape record directly, as an older build would have.
    const db = await conn.get();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({
        ...v1,
        timeline: { ...v1.timeline, version: 1 },
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    expect((await repo.get('old'))?.timeline.version).toBe(2);
  });
});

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
});

describe('IndexedDB settings', () => {
  it('stores strings by key', async () => {
    const settings = createIndexedDbSettings(connection());
    expect(await settings.get('themeMode')).toBeNull();
    await settings.set('themeMode', 'light');
    expect(await settings.get('themeMode')).toBe('light');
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

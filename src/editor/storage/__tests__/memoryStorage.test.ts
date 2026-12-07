import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import type { AnalysisCache } from 'stellar-core/ports/storage';
import { makeProject } from '../../test/fixtures';
import {
  createMemoryProjects,
  createMemorySettings,
  withMemoryFallback,
} from '../memoryStorage';

describe('memory projects', () => {
  it('lists newest first and keeps Exported across saves', async () => {
    const projects = createMemoryProjects();
    await projects.save(makeProject('a', 'A', 1));
    await projects.save(makeProject('b', 'B', 2));
    expect((await projects.list()).map(p => p.id)).toEqual(['b', 'a']);
    await projects.markExported('a', 5);
    await projects.save(makeProject('a', 'A', 3));
    expect((await projects.get('a'))?.exportedAt).toBe(5);
    await projects.remove('a');
    expect(await projects.get('a')).toBeNull();
  });
});

describe('memory settings', () => {
  it('starts from the seed', async () => {
    const settings = createMemorySettings({ editingMode: 'advanced' });
    expect(await settings.get('editingMode')).toBe('advanced');
    await settings.set('editingMode', 'standard');
    expect(await settings.get('editingMode')).toBe('standard');
    expect(await settings.get('other')).toBeNull();
  });
});

describe('analysis cache fallback', () => {
  it('moves to memory once IndexedDB fails', async () => {
    const failing: AnalysisCache = {
      get: () => Promise.reject(new Error('blocked')),
      save: () => Promise.reject(new Error('blocked')),
      rememberDisplayName: () => Promise.reject(new Error('blocked')),
      lastDisplayName: () => Promise.reject(new Error('blocked')),
    };
    const cache = withMemoryFallback(failing);
    const signals = makeSignals({ uri: 'clip://1' });
    expect(await cache.get('k')).toBeNull();
    await cache.save('k', signals, 'a.mp4');
    expect(await cache.get('k')).toEqual(signals);
    expect(await cache.lastDisplayName('clip://1')).toBe('a.mp4');
  });
});

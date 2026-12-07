// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startModuleWorker, workerUrlsAt } from '../workerUrls';

const made: { url: string; options?: WorkerOptions }[] = [];
const FakeWorker = vi.fn(function (url: string | URL, options?: WorkerOptions) {
  made.push({ url: String(url), options });
});

describe('workerUrlsAt', () => {
  it('uses the dev server’s worker URLs when running from source', () => {
    const urls = workerUrlsAt('/stellar/');
    expect(urls.analyze).toContain('analyze.worker');
    expect(urls.player).toContain('player.worker');
  });
});

describe('startModuleWorker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    made.length = 0;
  });

  it('starts a same-origin worker directly, as a module', () => {
    vi.stubGlobal('Worker', FakeWorker);
    startModuleWorker('/stellar/workers/player.worker-abc.js');
    expect(made).toEqual([
      {
        url: `${location.origin}/stellar/workers/player.worker-abc.js`,
        options: { type: 'module' },
      },
    ]);
  });

  it('imports a worker on another origin through a small local one', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    let shim: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
      shim = blob as Blob;
      return 'blob:shim';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    startModuleWorker(
      'https://cdn.example/stellar/workers/analyze.worker-abc.js',
    );
    expect(made).toEqual([{ url: 'blob:shim', options: { type: 'module' } }]);
    expect(await (shim as Blob | null)?.text()).toBe(
      'import "https://cdn.example/stellar/workers/analyze.worker-abc.js";',
    );
  });
});

import { makeSignals } from '../../engine/__fixtures__/signals';
import type { AnalysisCache } from '../../ports/storage';
import type { ProbeResult, StellarMediaErrorCode } from '../../types/media';
import type { ClipSignals } from '../../types/signals';
import { featuresFor, type EditingMode } from '../../state/features';
import { createAnalysisService } from '../analysis';

const PROBE: ProbeResult = {
  durationSec: 10,
  width: 1920,
  height: 1080,
  rotation: 0,
  createdAtMs: null,
  sizeBytes: 1000,
  lastModifiedMs: 2000,
  displayName: 'beach.mp4',
};

/** An in-memory cache that can be told to fail. */
function memoryCache(failing = false): AnalysisCache & {
  entries: Map<string, { signals: ClipSignals; name: string | null }>;
} {
  const entries = new Map<
    string,
    { signals: ClipSignals; name: string | null }
  >();
  const guard = (): void => {
    if (failing) throw new Error('storage down');
  };
  return {
    entries,
    async get(key) {
      guard();
      return entries.get(key)?.signals ?? null;
    },
    async save(key, signals, name) {
      guard();
      entries.set(key, { signals, name });
    },
    async rememberDisplayName(key, name) {
      guard();
      const entry = entries.get(key);
      if (entry && !entry.name) entry.name = name;
    },
    async lastDisplayName() {
      return null;
    },
  };
}

const errorCodeOf = (e: unknown): StellarMediaErrorCode | null =>
  (e as { code?: StellarMediaErrorCode } | null)?.code ?? null;

function setup(
  failingCache = false,
  version = 5,
  mode: EditingMode = 'advanced',
) {
  const signals = makeSignals({ uri: 'clip://1' });
  const analyzeClip = vi.fn(async () => signals);
  const media = {
    probe: vi.fn(async () => PROBE),
    analyzeClip,
    getAnalyzerVersion: () => version,
    errorCodeOf,
  };
  const cache = memoryCache(failingCache);
  const features = { mode };
  return {
    signals,
    analyzeClip,
    cache,
    features,
    service: createAnalysisService({
      media,
      cache,
      features: () => featuresFor(features.mode, false),
    }),
  };
}

describe('analyzeWithCache', () => {
  it('analyses once, then serves the cache', async () => {
    const { service, analyzeClip, signals, cache } = setup();
    expect(await service.analyzeWithCache('clip://1')).toEqual({
      signals,
      fromCache: false,
    });
    expect(await service.analyzeWithCache('clip://1')).toEqual({
      signals,
      fromCache: true,
    });
    expect(analyzeClip).toHaveBeenCalledTimes(1);
    expect([...cache.entries.keys()]).toEqual(['clip://1|1000|2000|5']);
    expect(cache.entries.get('clip://1|1000|2000|5')?.name).toBe('beach.mp4');
  });

  it('passes the analysis options through', async () => {
    const { service, analyzeClip } = setup();
    await service.analyzeWithCache('clip://1', { sampleFps: 4 });
    expect(analyzeClip).toHaveBeenCalledWith('clip://1', {
      sampleFps: 4,
      faces: true,
    });
  });

  it('still analyses when the cache is broken', async () => {
    const { service, analyzeClip, signals } = setup(true);
    expect(await service.analyzeWithCache('clip://1')).toEqual({
      signals,
      fromCache: false,
    });
    expect(analyzeClip).toHaveBeenCalledTimes(1);
  });
});

describe('cachedSignalsFor', () => {
  it('never analyses', async () => {
    const { service, analyzeClip } = setup();
    expect(await service.cachedSignalsFor('clip://1')).toBeNull();
    expect(analyzeClip).not.toHaveBeenCalled();
  });

  it('misses after an analyzer version change', async () => {
    const first = setup(false, 5);
    await first.service.analyzeWithCache('clip://1');
    const later = createAnalysisService({
      media: {
        probe: async () => PROBE,
        analyzeClip: first.analyzeClip,
        getAnalyzerVersion: () => 6,
        errorCodeOf,
      },
      cache: first.cache,
    });
    expect(await later.cachedSignalsFor('clip://1')).toBeNull();
  });

  it('is null when the file is gone', async () => {
    const service = createAnalysisService({
      media: {
        probe: async () => {
          throw new Error('E_URI_ACCESS');
        },
        analyzeClip: vi.fn(),
        getAnalyzerVersion: () => 5,
        errorCodeOf,
      },
      cache: memoryCache(),
    });
    expect(await service.cachedSignalsFor('clip://gone')).toBeNull();
  });
});

describe('editing modes', () => {
  it('Standard analyses without faces, under its own key', async () => {
    const { service, analyzeClip, cache } = setup(false, 5, 'standard');
    await service.analyzeWithCache('clip://1');
    expect(analyzeClip).toHaveBeenCalledWith('clip://1', { faces: false });
    expect([...cache.entries.keys()]).toEqual(['clip://1|1000|2000|5|nofaces']);
  });

  it('a saved edit reads either analysis; Standard drops the faces', async () => {
    const { service, features } = setup(false, 5, 'advanced');
    await service.analyzeWithCache('clip://1');
    features.mode = 'standard';
    const cached = await service.cachedSignalsFor('clip://1');
    expect(cached).not.toBeNull();
    expect(cached?.faceTimes).toEqual([]);
  });
});

describe('checkSource', () => {
  const failing = (code: string) =>
    createAnalysisService({
      media: {
        probe: async () => {
          throw { code };
        },
        analyzeClip: vi.fn(),
        getAnalyzerVersion: () => 5,
        errorCodeOf,
      },
      cache: memoryCache(),
    });

  it('a source that is only slow is not missing', async () => {
    expect(await failing('E_TIMEOUT').checkSource('content://x')).toEqual({
      reachable: true,
      signals: null,
    });
  });

  it('a source that cannot be opened is missing', async () => {
    expect(
      (await failing('E_URI_ACCESS').checkSource('content://x')).reachable,
    ).toBe(false);
  });
});

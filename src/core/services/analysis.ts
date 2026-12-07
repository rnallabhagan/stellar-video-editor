import { withoutFaces } from '../engine/score';
import type { MediaEngine } from '../ports/media';
import { defaultFeatures, type Features } from '../state/features';
import type { AnalysisCache } from '../ports/storage';
import type { ProbeResult } from '../types/media';
import type { AnalyzeOptions, ClipSignals } from '../types/signals';
import { analysisKey } from './analysisKey';

export type AnalysisResult = {
  signals: ClipSignals;
  /** True if loaded from the cache instead of analysed now. */
  fromCache: boolean;
};

export interface AnalysisService {
  /**
   * Signals for one clip: from the cache when the same file was analysed
   * before with the same analyzer version, otherwise analysed now and then
   * cached. A cache read or write failure never blocks analysis.
   */
  analyzeWithCache(
    uri: string,
    options?: Partial<AnalyzeOptions>,
  ): Promise<AnalysisResult>;
  /**
   * Cached signals only: never runs analysis. null if the file is gone,
   * changed since it was analysed, or was analysed by an older version.
   */
  cachedSignalsFor(uri: string): Promise<ClipSignals | null>;
  /**
   * One probe per source: whether it can still be opened, and its cached
   * signals (null when not cached). Opening a cloud-backed video can take
   * a long time, so callers should not wait on this to show the edit.
   */
  checkSource(
    uri: string,
  ): Promise<{ reachable: boolean; signals: ClipSignals | null }>;
}

/**
 * Analyses without faces (Standard editing mode) are cached apart, so a
 * clip picked in Advanced mode is analysed again with faces. Advanced keeps
 * the original key, so earlier analyses stay valid.
 */
export const modeKey = (key: string, faces: boolean): string =>
  faces ? key : `${key}|nofaces`;

export type AnalysisDeps = {
  media: Pick<
    MediaEngine,
    'probe' | 'analyzeClip' | 'getAnalyzerVersion' | 'errorCodeOf'
  >;
  cache: AnalysisCache;
  /** The editing mode's features now (CLAUDE.md §1 "Feature modes"). */
  features?: () => Features;
};

export function createAnalysisService({
  media,
  cache,
  features = defaultFeatures,
}: AnalysisDeps): AnalysisService {
  const baseKey = (
    uri: string,
    info: Pick<ProbeResult, 'sizeBytes' | 'lastModifiedMs'>,
  ): string =>
    analysisKey(
      uri,
      info.sizeBytes,
      info.lastModifiedMs,
      media.getAnalyzerVersion(),
    );

  /**
   * A saved edit uses whichever analysis exists (either mode), so switching
   * mode never re-analyses it; Standard drops the faces.
   */
  const cachedFor = async (
    uri: string,
    info: Pick<ProbeResult, 'sizeBytes' | 'lastModifiedMs'>,
  ): Promise<ClipSignals | null> => {
    const { faces } = features();
    const key = baseKey(uri, info);
    const signals =
      (await cache.get(modeKey(key, faces))) ??
      (await cache.get(modeKey(key, !faces)));
    return signals && !faces ? withoutFaces(signals) : signals;
  };

  return {
    async cachedSignalsFor(uri) {
      try {
        return await cachedFor(uri, await media.probe(uri));
      } catch {
        return null;
      }
    },

    async checkSource(uri) {
      let info;
      try {
        info = await media.probe(uri);
      } catch (error) {
        // Too slow is not gone: only a source that can't be opened is missing.
        return {
          reachable: media.errorCodeOf(error) === 'E_TIMEOUT',
          signals: null,
        };
      }
      try {
        return { reachable: true, signals: await cachedFor(uri, info) };
      } catch {
        return { reachable: true, signals: null };
      }
    },

    async analyzeWithCache(uri, options = {}) {
      const { faces } = features();
      const info = await media.probe(uri);
      const key = modeKey(baseKey(uri, info), faces);
      const { displayName } = info;
      const cached = await cache.get(key).catch(() => null);
      if (cached) {
        await cache
          .rememberDisplayName(key, displayName)
          .catch(() => undefined);
        return { signals: cached, fromCache: true };
      }
      const signals = await media.analyzeClip(uri, { ...options, faces });
      await cache.save(key, signals, displayName).catch(() => undefined);
      return { signals, fromCache: false };
    },
  };
}

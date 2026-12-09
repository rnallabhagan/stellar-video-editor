import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import type { MediaEngine } from 'stellar-core/ports/media';
import type { ClipSignals } from 'stellar-core/types/media';
import { createServices, type Services } from '../app/services';
import type { MediaLibrary } from '../host/mediaLibrary';
import { fakePlayerFactory } from './fakePlayer';

/** What the browser engine would read from each picked file, by name. */
export const FOOTAGE: Record<string, ClipSignals> = {
  'beach.mp4': makeSignals({
    durationSec: 40,
    createdAtMs: 1000,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t)),
  }),
  'hike.mp4': makeSignals({
    durationSec: 30,
    createdAtMs: 3000,
    motion: t => 0.05 + 0.4 * Math.max(0, Math.cos(t / 3)),
  }),
  'party.mov': makeSignals({
    durationSec: 25,
    createdAtMs: 2000,
    rms: t => 0.1 + 0.2 * Math.max(0, Math.cos(t / 2)),
  }),
};

/**
 * jsdom has no video decoder: this stands in for stellar-media-web, reading
 * the picked files through the real media library like the engine does.
 */
export function engineFor(library: () => MediaLibrary): MediaEngine {
  const fileOf = (
    uri: string,
  ): Promise<{ name: string; size: number; lastModified: number }> =>
    library().resolve(uri);
  const signalsOf = async (uri: string): Promise<ClipSignals> => {
    const found = FOOTAGE[(await fileOf(uri)).name];
    if (!found) throw Object.assign(new Error('bad'), { code: 'E_DECODE' });
    return { ...found, uri };
  };
  const notHere = (): Promise<never> => Promise.reject(new Error('n/a'));
  return {
    probe: async uri => {
      const file = await fileOf(uri);
      return {
        durationSec: (await signalsOf(uri)).durationSec,
        width: 1920,
        height: 1080,
        rotation: 0,
        createdAtMs: null,
        sizeBytes: file.size,
        lastModifiedMs: file.lastModified,
        displayName: file.name,
      };
    },
    analyzeClip: signalsOf,
    cancelAnalysis: () => undefined,
    getAnalyzerVersion: () => 7,
    onAnalyzeProgress: () => () => undefined,
    getThumbnail: async (uri, sec, width) =>
      `data:image/jpeg;base64,${btoa(`${uri}@${sec}w${width}`)}`,
    errorCodeOf: error =>
      error instanceof Error && 'code' in error ? 'E_DECODE' : null,
    photoToVideo: notHere,
    getFilterThumbnail: notHere,
    matchFrame: notHere,
    renderPreview: notHere,
    exportVideo: notHere,
    grabFrame: notHere,
    cancelRender: () => undefined,
    onRenderProgress: () => () => undefined,
    getEncoderLimits: () => ({ uhd: false, uhd60: false, fhd60: false }),
    getFreeSpaceBytes: () => -1,
  };
}

/** Services on [indexedDB] with the fake engine and a fake player. */
/** Videos the fake host hands over on the next Add clips, per services. */
const hostPicks = new WeakMap<Services, File[]>();

/** The host will hand over [files] when Add clips asks next. */
export function pickNext(services: Services, files: File[]): void {
  hostPicks.set(services, files);
}

export function servicesOn(
  indexedDB: IDBFactory,
  makePlayer: Services['makePlayer'] = fakePlayerFactory().make,
  advanced: Services['advanced'] = null,
): Services {
  let library: MediaLibrary | null = null;
  const services = createServices({
    indexedDB,
    makePlayer,
    advanced,
    // The add-on's tools show only in Advanced mode.
    mode: advanced ? 'advanced' : undefined,
    media: engineFor(() => {
      if (!library) throw new Error('not wired yet');
      return library;
    }),
    // The host's onRequestFiles: whatever pickNext set up.
    requestVideos: async () => {
      const files = hostPicks.get(services) ?? [];
      hostPicks.delete(services);
      return files.map(file => ({
        name: file.name,
        thumbnail: null,
        read: async onProgress => {
          const uri = await services.mediaLibrary.add({ file });
          onProgress(1);
          return { uri, name: file.name, complete: Promise.resolve() };
        },
      }));
    },
  });
  library = services.mediaLibrary;
  return services;
}

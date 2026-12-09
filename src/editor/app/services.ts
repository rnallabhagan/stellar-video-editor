import { createIncomingStore, type IncomingStoreApi } from '../host/incoming';
import { createClipAdder, type ClipAdder } from 'stellar-core/editing/addClips';
import {
  createClipCommands,
  type ClipCommands,
} from 'stellar-core/editing/clipCommands';
import {
  createEditCommands,
  type EditCommands,
} from 'stellar-core/editing/commands';
import type { MediaEngine } from 'stellar-core/ports/media';
import type { EditorError } from '../../errors';
import type {
  AnalysisCache,
  ProjectRepository,
  SettingsRepository,
} from 'stellar-core/ports/storage';
import {
  createAnalysisService,
  type AnalysisService,
} from 'stellar-core/services/analysis';
import {
  createVideoMaker,
  type MakingStoreApi,
} from 'stellar-core/services/making';
import {
  createProjectService,
  type ProjectService,
} from 'stellar-core/services/projects';
import {
  createEditStore,
  type EditStoreApi,
} from 'stellar-core/state/editStore';
import {
  createEditingModeStore,
  featuresFor,
  type EditingMode,
  type EditingModeStoreApi,
} from 'stellar-core/state/features';
import {
  createExportPrefsStore,
  type ExportPrefs,
} from 'stellar-core/state/exportPrefsStore';
import {
  createHistoryStore,
  type HistoryStoreApi,
} from 'stellar-core/state/historyStore';
import {
  createProjectsStore,
  type ProjectsStoreApi,
} from 'stellar-core/state/projectsStore';
import type { AdvancedPlugin } from 'stellar-core/types/edition';
import advancedAddOn from 'stellar-edition';
import {
  createPendingClipsStore,
  type PendingClipsStoreApi,
} from 'stellar-core/state/pendingClipsStore';
import type { StoreApi } from 'zustand/vanilla';
import type { Track } from 'stellar-core/types/music';
import {
  createWebMediaEngine,
  createWebPlayer,
  faceAssetsAt,
  MediaError,
  songFacts,
  workerUrlsAt,
} from 'stellar-media-web';
import type {
  MediaBlob,
  SongAnalysis,
  SongFacts,
  SongOptions,
  WebPlayer,
} from 'stellar-media-web';
import {
  createHostMusic,
  type HostMusic,
  type SongLimits,
} from '../host/hostMusic';
import { createBundledFetcher, isBundled } from '../host/assets';
import { createHostClips, type HostClipsStoreApi } from '../host/hostClips';
import { createHostPick, type HostPickStoreApi } from '../host/hostPick';
import {
  createHostMediaLibrary,
  type MediaLibrary,
} from '../host/mediaLibrary';
import { createDbConnection, openStellarDb } from '../storage/database';
import { createIndexedDbAnalysisCache } from '../storage/indexedDbStorage';
import {
  createMemoryProjects,
  createMemorySettings,
  withMemoryFallback,
} from '../storage/memoryStorage';

/**
 * The edit's still, kept with it in memory. Nothing shows it large (there
 * is no list of saved edits), so the engine's small size is enough.
 */
export const SAVED_STILL_WIDTH = 320;

/**
 * Composition root: the one place where the browser adapters meet
 * stellar-core. Each mounted editor makes one set; tests make their own,
 * each on a fresh database.
 */
/** The finished video, as the host's onExport receives it. */
export type ExportResult = {
  blob: Blob;
  fileName: string;
  durationSec: number;
  width: number;
  height: number;
};

export type RequestMusic = (hooks: {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}) => Promise<Track | null>;

/** A video the host picked for Add clips, not downloaded yet. */
export type PickedVideo = {
  name: string;
  /** The host's picture of it, for its tile while it loads. */
  thumbnail: string | null;
  /**
   * Downloads it into the media library (again on Retry); [onProgress]
   * gets 0–1. Rejects (already reported to the host) when it can't.
   */
  read: (onProgress: (fraction: number) => void) => Promise<{
    uri: string;
    name: string;
    /**
     * Settles once it's all downloaded: it answers as soon as it can be
     * read, and is analysed while the rest comes in. Rejects (already
     * reported) if the download stops; the video is forgotten then.
     */
    complete: Promise<void>;
  }>;
};

export type Services = {
  projects: ProjectRepository;
  analysisCache: AnalysisCache;
  settings: SettingsRepository;
  projectsStore: ProjectsStoreApi;
  /** The host's videos by `host:` uri, in memory. */
  mediaLibrary: MediaLibrary;
  /** The browser's media stack (stellar-media-web). */
  media: MediaEngine;
  /** Ends the media stack's workers (the editor is closing). */
  disposeMedia: () => void;
  /**
   * The file behind any uri an edit uses: picked videos (the media
   * library) and the bundled music. What the player is given.
   */
  resolveMediaFile: (uri: string) => Promise<MediaBlob>;
  /**
   * The live player, drawing on [canvas] (stellar-media-web: a worker
   * decodes and draws, the page plays the sound). Tests pass a fake:
   * jsdom has no workers or OffscreenCanvas.
   */
  makePlayer: (canvas: HTMLCanvasElement) => WebPlayer;
  /** The edit being worked on, and its Undo / Redo. */
  edit: EditStoreApi;
  history: HistoryStoreApi;
  /** The edit's big changes (length, style, size, music, Cut on the beat), one Undo each. */
  commands: EditCommands;
  /** Changes to one clip (split, duplicate, delete, move, its sound), one Undo each. */
  clips: ClipCommands;
  /** Adds videos (or another part of one) to the edit without re-making it. */
  adder: ClipAdder;
  /** Videos being added: placeholders on the timeline until they're read. */
  pending: PendingClipsStoreApi;
  /** Quality and frame rate for saving (Video settings → Quality). */
  exportPrefs: StoreApi<ExportPrefs>;
  /** Signals per clip, analysed once and cached (IndexedDB). */
  analysis: AnalysisService;
  /** Saving and opening the edit (in memory, for this mount). */
  projectService: ProjectService;
  /** The host's videos in the order passed, with names and thumbnails. */
  chosen: HostClipsStoreApi;
  /**
   * The host's videos from the moment the editor opens, while they load:
   * placeholders on the timeline until each is read and handed to the edit.
   */
  incoming: IncomingStoreApi;
  /**
   * Asks the host for more videos (Add clips); null when the host can't
   * hand any over. Answers as soon as the host's picker does: each video
   * is downloaded into the media library when its tile asks (`read`).
   */
  requestVideos: (() => Promise<PickedVideo[]>) | null;
  /**
   * Asks the host for a song (Music → From your library), reads and
   * analyses it; the track, or null when cancelled or it failed (the host
   * is told). Null when the host has no picker.
   */
  requestMusic: RequestMusic | null;
  /** The host's name for the exported file (without .mp4), or null for the edit's title. */
  exportFileName: string | null;
  /** Hands the exported video to the host; null: a download instead. */
  deliverExport: ((result: ExportResult) => Promise<void>) | null;
  /** The host's picker is open (Add clips, music from the host). */
  hostPick: HostPickStoreApi;
  /** The host's songs analysed for this editor ("Your music"). */
  hostMusic: HostMusic;
  /** Tells the host about a problem the user was shown (its onError). */
  reportError: (error: EditorError) => void;
  /** Making a video from picked clips (the Making video screen). */
  maker: MakingStoreApi;
  /**
   * The advanced add-on's hooks (ramp presets, Snap ramps to beats), or
   * null in the store edition, where those controls don't appear at all
   * (no add-on code there). Screens show them only in Advanced mode
   * (`useAddOn`).
   */
  advanced: AdvancedPlugin | null;
  /** Standard / Advanced editing mode. */
  editingMode: EditingModeStoreApi;
};

export function createServices(
  options: {
    indexedDB?: IDBFactory;
    media?: MediaEngine;
    makePlayer?: Services['makePlayer'];
    /** Tests pick the edition; the app gets the build's (`stellar-edition`). */
    advanced?: AdvancedPlugin | null;
    /** The host's editing mode; Standard by default. */
    mode?: EditingMode;
    /** Where the host serves the editor's assets (music). Default `/stellar/`. */
    assetsUrl?: string;
    /** Finds a song's beats; default: the web media engine's analysis worker. */
    analyzeSong?: (
      uri: string,
      options: SongOptions,
      onProgress?: (fraction: number) => void,
    ) => Promise<SongAnalysis>;
    /** A song's length from its headers; default: read with WebCodecs. */
    songFacts?: (file: MediaBlob) => Promise<SongFacts>;
    /** The host's limits for its songs. */
    songLimits?: SongLimits;
    /** Songs from the host (see `Services.requestMusic`). */
    requestMusic?: RequestMusic;
    /** Add clips through the host (see `Services.requestVideos`). */
    requestVideos?: Services['requestVideos'];
    deliverExport?: Services['deliverExport'];
    exportFileName?: string;
    reportError?: Services['reportError'];
  } = {},
): Services {
  const db = createDbConnection(() =>
    openStellarDb(options.indexedDB ?? globalThis.indexedDB),
  );
  // One edit per mount: nothing about it is kept in the host's origin.
  const projects = createMemoryProjects();
  // Analyses are kept (by file, not by its contents) so the same videos open faster.
  const analysisCache = withMemoryFallback(createIndexedDbAnalysisCache(db));
  const mediaLibrary = createHostMediaLibrary();
  const assetsUrl = options.assetsUrl ?? '/stellar/';
  const fetchBundled = createBundledFetcher(assetsUrl);
  const workerUrls = workerUrlsAt(assetsUrl);
  let disposeMedia = (): void => undefined;
  let analyzeSong =
    options.analyzeSong ??
    (() =>
      Promise.reject(new MediaError('E_DECODE', 'Songs can’t be analysed.')));
  const makeWebMedia = (): MediaEngine => {
    const web = createWebMediaEngine({
      resolveFile: uri => mediaLibrary.resolve(uri),
      faceAssets: faceAssetsAt(assetsUrl),
      analyzeWorkerUrl: workerUrls.analyze,
    });
    disposeMedia = () => web.dispose();
    analyzeSong = options.analyzeSong ?? web.analyzeSong;
    return web;
  };
  const media = options.media ?? makeWebMedia();
  const projectsStore = createProjectsStore(projects);

  const settings = createMemorySettings(
    options.mode ? { editingMode: options.mode } : {},
  );
  const advanced =
    options.advanced === undefined ? advancedAddOn : options.advanced;
  const editingMode = createEditingModeStore(settings);
  if (options.mode) editingMode.setState({ mode: options.mode });
  const features = () =>
    featuresFor(editingMode.getState().mode, advanced !== null);

  const edit = createEditStore(features);
  const history = createHistoryStore(edit);
  const pending = createPendingClipsStore();
  const analysis = createAnalysisService({
    media,
    cache: analysisCache,
    features,
  });
  const projectService = createProjectService({
    media: {
      getThumbnail: (uri, sec, width = SAVED_STILL_WIDTH) =>
        media.getThumbnail(uri, sec, width),
    },
    projects,
    analysis,
    edit,
    projectsStore,
    warn: (message, error) => console.warn(message, error),
  });
  const hostMusic = createHostMusic({
    library: mediaLibrary,
    facts: options.songFacts ?? songFacts,
    analyze: (uri, songOptions, onProgress) =>
      analyzeSong(uri, songOptions, onProgress),
    inUse: () => {
      const { past, future } = history.getState();
      return [edit.getState(), ...past, ...future].flatMap(s => [
        s.trackId,
        ...(s.timeline ? [s.timeline.music.trackId] : []),
      ]);
    },
    limits: options.songLimits,
    report: error => options.reportError?.(error),
  });
  const resolveMediaFile = (uri: string): Promise<MediaBlob> =>
    isBundled(uri) ? fetchBundled(uri) : mediaLibrary.resolve(uri);
  const adder = createClipAdder({
    edit,
    history,
    analysis,
    pending,
    media,
    mode: () => editingMode.getState().mode,
  });
  return {
    mediaLibrary,
    media,
    disposeMedia: () => disposeMedia(),
    resolveMediaFile,
    makePlayer:
      options.makePlayer ??
      (canvas =>
        createWebPlayer({
          canvas,
          resolveFile: resolveMediaFile,
          workerUrl: workerUrls.player,
        })),
    projects,
    analysisCache,
    settings,
    projectsStore,
    edit,
    history,
    commands: createEditCommands({ edit, history }),
    clips: createClipCommands({ edit, history }),
    adder,
    pending,
    exportPrefs: createExportPrefsStore(),
    analysis,
    projectService,
    chosen: createHostClips(),
    incoming: createIncomingStore(),
    requestVideos: options.requestVideos ?? null,
    requestMusic: options.requestMusic ?? null,
    deliverExport: options.deliverExport ?? null,
    reportError: options.reportError ?? (() => undefined),
    hostPick: createHostPick(),
    hostMusic,
    exportFileName: options.exportFileName ?? null,
    maker: createVideoMaker({
      media,
      analysis,
      edit,
      history,
      projects: projectService,
      // Videos read after the user changed the shown edit join it in place.
      join: signals => void adder.join(signals),
    }),
    advanced,
    editingMode,
  };
}

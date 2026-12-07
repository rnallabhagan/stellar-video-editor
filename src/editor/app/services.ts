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
import { createWebMediaEngine, createWebPlayer } from 'stellar-media-web';
import type { WebPlayer } from 'stellar-media-web';
import { createBundledFetcher, isBundled } from '../host/assets';
import { createHostClips, type HostClipsStoreApi } from '../host/hostClips';
import {
  createHostMediaLibrary,
  type MediaLibrary,
} from '../host/mediaLibrary';
import { createDbConnection, openStellarDb } from '../storage/database';
import {
  createIndexedDbAnalysisCache,
  createIndexedDbProjects,
  createIndexedDbSettings,
} from '../storage/indexedDbStorage';

/**
 * Saved edits' stills fill Home's hero (about 700 CSS px wide, twice that
 * on Retina screens): 1280 px JPEGs, about 77 kB in each project record.
 * The engine's default (320 px, as on the phone) stays for small ones.
 */
export const SAVED_STILL_WIDTH = 1280;

/**
 * Composition root (docs/ARCHITECTURE.md §3): the one place where the web
 * app's adapters meet stellar-core. The app makes one set at start
 * (App.tsx); tests make their own, each on a fresh database.
 */
export type Services = {
  projects: ProjectRepository;
  analysisCache: AnalysisCache;
  settings: SettingsRepository;
  projectsStore: ProjectsStoreApi;
  /** The host's videos by `host:` uri, in memory. */
  mediaLibrary: MediaLibrary;
  /** The browser's media stack (stellar-media-web). */
  media: MediaEngine;
  /**
   * The file behind any uri an edit uses: picked videos (the media
   * library) and the bundled music. What the player is given.
   */
  resolveMediaFile: (uri: string) => Promise<Blob>;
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
  /** Saving and opening edits (Recent edits). */
  projectService: ProjectService;
  /** The host's videos in the order passed, with names and thumbnails. */
  chosen: HostClipsStoreApi;
  /** Making a video from picked clips (the Making video screen). */
  maker: MakingStoreApi;
  /**
   * The advanced add-on's hooks (ramp presets, Snap ramps to beats), or
   * null in the store edition, where those controls don't appear at all
   * (CLAUDE.md §1 "Editions"). Screens show them only in Advanced mode
   * (`useAddOn`).
   */
  advanced: AdvancedPlugin | null;
  /** Standard / Advanced editing mode (CLAUDE.md §1 "Feature modes"). */
  editingMode: EditingModeStoreApi;
};

export function createServices(
  options: {
    indexedDB?: IDBFactory;
    media?: MediaEngine;
    makePlayer?: Services['makePlayer'];
    /** Tests pick the edition; the app gets the build's (`stellar-edition`). */
    advanced?: AdvancedPlugin | null;
    /** Tests start in a mode; the app reads the saved one (`load`). */
    mode?: EditingMode;
    /** Where the host serves the editor's assets (music). Default `/stellar/`. */
    assetsUrl?: string;
  } = {},
): Services {
  const db = createDbConnection(() =>
    openStellarDb(options.indexedDB ?? globalThis.indexedDB),
  );
  const projects = createIndexedDbProjects(db);
  const analysisCache = createIndexedDbAnalysisCache(db);
  const mediaLibrary = createHostMediaLibrary();
  const fetchBundled = createBundledFetcher(options.assetsUrl ?? '/stellar/');
  const media =
    options.media ??
    createWebMediaEngine({ resolveFile: uri => mediaLibrary.resolve(uri) });
  const projectsStore = createProjectsStore(projects);

  const settings = createIndexedDbSettings(db);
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
  const resolveMediaFile = (uri: string): Promise<Blob> =>
    isBundled(uri) ? fetchBundled(uri) : mediaLibrary.resolve(uri);
  return {
    mediaLibrary,
    media,
    resolveMediaFile,
    makePlayer:
      options.makePlayer ??
      (canvas => createWebPlayer({ canvas, resolveFile: resolveMediaFile })),
    projects,
    analysisCache,
    settings,
    projectsStore,
    edit,
    history,
    commands: createEditCommands({ edit, history }),
    clips: createClipCommands({ edit, history }),
    adder: createClipAdder({
      edit,
      history,
      analysis,
      pending,
      mode: () => editingMode.getState().mode,
    }),
    pending,
    exportPrefs: createExportPrefsStore(),
    analysis,
    projectService,
    chosen: createHostClips(),
    maker: createVideoMaker({
      media,
      analysis,
      edit,
      history,
      projects: projectService,
    }),
    advanced,
    editingMode,
  };
}

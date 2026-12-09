import { createStore, type StoreApi } from 'zustand/vanilla';
import type { MediaEngine } from '../ports/media';
import type { EditStoreApi } from '../state/editStore';
import type { HistoryStoreApi } from '../state/historyStore';
import type { StellarMediaErrorCode } from '../types/media';
import type { ClipSignals } from '../types/signals';
import type { ClipOrder, EditMode } from '../types/timeline';
import { overallProgress } from '../utils/analyzingProgress';
import type { AnalysisService } from './analysis';
import type { ProjectService } from './projects';

export type MakingStatus =
  | 'idle'
  /** Reading the clips one by one (cached ones are instant). */
  | 'reading'
  /** All read: cutting the edit and saving it. */
  | 'finishing'
  | 'made'
  | 'failed'
  | 'cancelled';

/** Why no edit came out: no clip could be read, or nothing worth keeping. */
export type MakingFailure = 'noneReadable' | 'noMoments';

export type MakingState = {
  status: MakingStatus;
  /** The picked videos, in pick order. */
  uris: string[];
  /** Their lengths (0 = unknown), so progress is weighted by length. */
  durations: number[];
  /** Clips finished: read, or skipped as unreadable. */
  doneCount: number;
  /** 0–1 of the clip being read. */
  current: number;
  /** Signals of each clip read so far, by its index in `uris`. */
  read: Record<number, ClipSignals>;
  /** Clips that couldn't be read (left out of the edit). */
  skipped: number;
  /** Why the last of them couldn't be read (shown on failure); null if unknown. */
  lastErrorCode: StellarMediaErrorCode | null;
  /** When reading started (ms), for the time left. */
  startedAt: number | null;
  failure: MakingFailure | null;
  /**
   * The saved project once made; null when saving failed (the edit is
   * still open in the edit store, it just isn't in Recent edits).
   */
  projectId: string | null;
};

export type MakingActions = {
  /**
   * A new edit from picked videos (the phone's Analyzing): reads each clip
   * through the analysis cache, re-cutting the edit after each one so its
   * picks can show live, then saves it. Resolves once made, failed or
   * cancelled; a newer `start` replaces a running one.
   */
  start: (uris: readonly string[], options?: MakingOptions) => Promise<void>;
  /**
   * One more video for the run under way (it arrived while the others were
   * read): it is read after them and joins the edit. False when reading is
   * over (cutting, made, failed): add it to the edit another way.
   */
  add: (uri: string) => boolean;
  /** Stops reading. A save already under way may still finish. */
  cancel: () => void;
};

export type MakingOptions = {
  /** Highlight reel (default) or long video. */
  mode?: EditMode;
  /**
   * 'given' keeps `uris` in their order (web Chosen clips: as picked or
   * dragged); default by filming date.
   */
  order?: ClipOrder;
  /**
   * Where each video goes in the edit (lower first) when they arrive out of
   * order (the host's downloads); default: the order they were read in.
   */
  rankOf?: (uri: string) => number;
};

export type MakingStore = MakingState & MakingActions;
export type MakingStoreApi = StoreApi<MakingStore>;

export type MakingDeps = {
  media: Pick<
    MediaEngine,
    'probe' | 'cancelAnalysis' | 'onAnalyzeProgress' | 'errorCodeOf'
  >;
  analysis: Pick<AnalysisService, 'analyzeWithCache'>;
  edit: EditStoreApi;
  history: HistoryStoreApi;
  projects: Pick<ProjectService, 'saveCurrentEditQuietly'>;
  /** Clock (tests pass their own). */
  now?: () => number;
};

const IDLE: MakingState = {
  status: 'idle',
  uris: [],
  durations: [],
  doneCount: 0,
  current: 0,
  read: {},
  skipped: 0,
  lastErrorCode: null,
  startedAt: null,
  failure: null,
  projectId: null,
};

/** Overall 0–1 progress, weighted by clip length; 1 once all are read. */
export function makingProgress(s: MakingState): number {
  if (s.status === 'finishing' || s.status === 'made') return 1;
  return overallProgress(s.durations, s.doneCount, s.current);
}

/**
 * Making a video from picked clips: the use case behind the Making video
 * screen (the phone's Analyzing), platform-free.
 * Each app makes one in its composition root.
 */
export function createVideoMaker({
  media,
  analysis,
  edit,
  history,
  projects,
  now = Date.now,
}: MakingDeps): MakingStoreApi {
  return createStore<MakingStore>()((set, get) => {
    /** Bumped by every start and cancel: an older run stops at its next step. */
    let run = 0;

    /** The running read's ordering (start's rankOf). */
    let rankOf: ((uri: string) => number) | null = null;
    const lengthOf = (uri: string): Promise<number> =>
      media.probe(uri).then(
        info => info.durationSec,
        () => 0,
      );

    const read = async (uris: string[], mine: number): Promise<void> => {
      const live = (): boolean => run === mine;
      const durations = await Promise.all(uris.map(lengthOf));
      if (!live()) return;
      // Videos added while probing kept their place (0 until probed).
      set(s => ({
        durations: s.uris.map((_, i) => durations[i] ?? s.durations[i] ?? 0),
        startedAt: now(),
      }));

      let readingUri: string | null = null;
      const stopListening = media.onAnalyzeProgress(event => {
        if (live() && event.uri === readingUri)
          set({ current: event.progress });
      });
      const done: ClipSignals[] = [];
      /** What's read so far, in the edit's order. */
      const inOrder = (): ClipSignals[] =>
        rankOf
          ? [...done].sort(
              (a, b) => (rankOf?.(a.uri) ?? 0) - (rankOf?.(b.uri) ?? 0),
            )
          : [...done];
      try {
        // get().uris grows when a video is added during the run (add).
        for (let index = 0; index < get().uris.length; index++) {
          const uri = get().uris[index];
          if (!live()) return;
          readingUri = uri;
          set({ current: 0 });
          try {
            const { signals } = await analysis.analyzeWithCache(uri);
            if (!live()) return;
            done.push(signals);
            // Re-cut with what's read so far: the picks show as they come.
            edit.getState().setSignals(inOrder());
            set(s => ({ read: { ...s.read, [index]: signals } }));
          } catch (error) {
            if (!live()) return;
            if (media.errorCodeOf(error) === 'E_CANCELLED') {
              run += 1;
              set({ status: 'cancelled' });
              return;
            }
            set(s => ({
              skipped: s.skipped + 1,
              lastErrorCode: media.errorCodeOf(error),
            }));
          }
          set({ doneCount: index + 1 });
        }
      } finally {
        stopListening();
      }

      set({ status: 'finishing' });
      if (done.length === 0) {
        set({ status: 'failed', failure: 'noneReadable' });
        return;
      }
      const timeline = edit.getState().timeline;
      if (!timeline || timeline.clips.length === 0) {
        set({ status: 'failed', failure: 'noMoments' });
        return;
      }
      // A failed save doesn't block the edit (it's logged); it just won't
      // be in Recent edits.
      await projects.saveCurrentEditQuietly();
      if (!live()) return;
      set({ status: 'made', projectId: edit.getState().projectId });
    };

    return {
      ...IDLE,

      start: async (
        uris,
        { mode = 'reel', order = 'date', rankOf: rank } = {},
      ) => {
        if (get().status === 'reading') media.cancelAnalysis();
        run += 1;
        const mine = run;
        rankOf = rank ?? null;
        const picked = [...new Set(uris)]; // the same video picked twice counts once
        edit.getState().startNew(picked, [], mode, order);
        history.getState().clear(); // a new edit: the old steps don't apply
        set({ ...IDLE, status: 'reading', uris: picked });
        try {
          await read(picked, mine);
        } catch {
          // Anything unexpected (the engine, the store): no edit came out.
          if (run === mine) set({ status: 'failed', failure: 'noneReadable' });
        }
      },

      add: uri => {
        const s = get();
        if (s.status !== 'reading') return false;
        // Already in this run (a retried download): the caller adds it later.
        if (s.uris.includes(uri)) return false;
        set({ uris: [...s.uris, uri], durations: [...s.durations, 0] });
        // In the edit's list of videos too (the clip bin, saving).
        const e = edit.getState();
        const sources = [...e.sourceUris, uri];
        if (rankOf) {
          const rank = rankOf;
          sources.sort((a, b) => rank(a) - rank(b));
        }
        edit.setState({ sourceUris: sources });
        const mine = run;
        void lengthOf(uri).then(sec => {
          if (run !== mine) return;
          set(now => ({
            durations: now.uris.map((u, i) =>
              u === uri ? sec : now.durations[i] ?? 0,
            ),
          }));
        });
        return true;
      },

      cancel: () => {
        const { status } = get();
        if (status !== 'reading' && status !== 'finishing') return;
        run += 1;
        media.cancelAnalysis();
        set({ status: 'cancelled' });
      },
    };
  });
}

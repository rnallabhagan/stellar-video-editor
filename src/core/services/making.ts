import { createStore, type StoreApi } from 'zustand/vanilla';
import type { MediaEngine } from '../ports/media';
import type { EditStoreApi } from '../state/editStore';
import type { HistoryStoreApi } from '../state/historyStore';
import type { StellarMediaErrorCode } from '../types/media';
import type { ClipSignals } from '../types/signals';
import type { Aspect, ClipOrder, EditMode } from '../types/timeline';
import { overallProgress } from '../utils/analyzingProgress';
import type { AnalysisService } from './analysis';
import type { ProjectService } from './projects';

export type MakingStatus =
  | 'idle'
  /** Reading the clips, a few at once (cached ones are instant). */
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
  /** 0–1 of each clip being read now, by its index in `uris`. */
  reading: Record<number, number>;
  /** Signals of each clip read so far, by its index in `uris`. */
  read: Record<number, ClipSignals>;
  /** Clips that couldn't be read (left out of the edit). */
  skipped: number;
  /** Which ones, by index in `uris`. */
  skippedAt: Record<number, true>;
  /** Why the last of them couldn't be read (shown on failure); null if unknown. */
  lastErrorCode: StellarMediaErrorCode | null;
  /** When reading started (ms), for the time left. */
  startedAt: number | null;
  failure: MakingFailure | null;
  /**
   * The edit has clips (the first video is in): it can be shown and played
   * while the others are still read. Until the user changes it, each video
   * read re-cuts it; after that, each one joins it in place (`join`).
   */
  shown: boolean;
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
  /**
   * The edit's shape (the host's): kept through every re-cut, where the
   * shape otherwise follows the clips read so far.
   */
  aspect?: Aspect;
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
  /**
   * Puts a video's highlights into the edit as it is (one Undo step),
   * for videos read after the user changed the shown edit. Without it the
   * edit is always re-cut.
   */
  join?: (signals: ClipSignals) => void;
  /** Clock (tests pass their own). */
  now?: () => number;
};

const IDLE: MakingState = {
  status: 'idle',
  uris: [],
  durations: [],
  doneCount: 0,
  reading: {},
  read: {},
  skipped: 0,
  skippedAt: {},
  lastErrorCode: null,
  startedAt: null,
  failure: null,
  shown: false,
  projectId: null,
};

/**
 * Videos analysed at once. The analysis worker takes several jobs; two
 * keep a phone's hardware decoders (shared with the player) from running
 * out, and a big video no longer holds the others back.
 */
export const ANALYSE_AT_ONCE = 2;

/** Overall 0–1 progress, weighted by clip length; 1 once all are read. */
export function makingProgress(s: MakingState): number {
  if (s.status === 'finishing' || s.status === 'made') return 1;
  return overallProgress(
    s.durations,
    s.uris.map((_, i) => (s.read[i] || s.skippedAt[i] ? 1 : s.reading[i] ?? 0)),
  );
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
  join,
  now = Date.now,
}: MakingDeps): MakingStoreApi {
  return createStore<MakingStore>()((set, get) => {
    /** Bumped by every start and cancel: an older run stops at its next step. */
    let run = 0;

    /** The running read's ordering (start's rankOf). */
    let rankOf: ((uri: string) => number) | null = null;
    /** The running read's shape (start's aspect), if fixed. */
    let shape: Aspect | null = null;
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

      const stopListening = media.onAnalyzeProgress(event => {
        if (!live()) return;
        const index = get().uris.indexOf(event.uri);
        if (index < 0 || get().reading[index] === undefined) return;
        set(s => ({ reading: { ...s.reading, [index]: event.progress } }));
      });
      const done: ClipSignals[] = [];
      /** The edit's order: the host's (rankOf), else the order picked. */
      const rank = (uri: string): number =>
        rankOf ? rankOf(uri) : get().uris.indexOf(uri);
      const inOrder = (): ClipSignals[] =>
        [...done].sort((a, b) => rank(a.uri) - rank(b.uri));
      const finish = (index: number, change: Partial<MakingState>): void =>
        set(s => {
          const reading = { ...s.reading };
          delete reading[index];
          return { ...change, reading, doneCount: s.doneCount + 1 };
        });
      /** The edit as the last re-cut left it: anything else is the user's. */
      let lastCut: unknown = null;
      /** The user changed the shown edit: later videos join it in place. */
      let joining = false;
      const take = (signals: ClipSignals): void => {
        done.push(signals);
        const e = edit.getState();
        if (!joining && lastCut !== null && e.timeline !== lastCut && join) {
          joining = true;
        }
        if (joining && join) {
          join(signals);
          return;
        }
        // Re-cut with what's read so far: the picks show as they come.
        e.setSignals(inOrder());
        if (shape) edit.getState().setAspect(shape);
        const cut = edit.getState().timeline;
        lastCut = cut;
        if (!get().shown && cut && cut.clips.length > 0) set({ shown: true });
      };
      /** Index of the next clip to read. */
      let next = 0;
      let stopped = false;
      /** One reader: takes the next clip until none are left. */
      const reader = async (): Promise<void> => {
        // get().uris grows when a video is added during the run (add).
        while (live() && !stopped && next < get().uris.length) {
          const index = next++;
          const uri = get().uris[index];
          set(s => ({ reading: { ...s.reading, [index]: 0 } }));
          try {
            const { signals } = await analysis.analyzeWithCache(uri);
            if (!live()) return;
            take(signals);
            finish(index, { read: { ...get().read, [index]: signals } });
          } catch (error) {
            if (!live()) return;
            if (media.errorCodeOf(error) === 'E_CANCELLED') {
              stopped = true;
              run += 1;
              set({ status: 'cancelled' });
              return;
            }
            finish(index, {
              skipped: get().skipped + 1,
              skippedAt: { ...get().skippedAt, [index]: true },
              lastErrorCode: media.errorCodeOf(error),
            });
          }
        }
      };
      try {
        // Again while videos arrived as the last readers finished.
        while (live() && !stopped && next < get().uris.length) {
          await Promise.all(
            Array.from({ length: ANALYSE_AT_ONCE }, () => reader()),
          );
        }
      } finally {
        stopListening();
      }
      if (!live() || stopped) return;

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
        { mode = 'reel', order = 'date', rankOf: rank, aspect } = {},
      ) => {
        if (get().status === 'reading') media.cancelAnalysis();
        run += 1;
        const mine = run;
        rankOf = rank ?? null;
        shape = aspect ?? null;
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

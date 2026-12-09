import type { EditingMode } from '../state/features';
import { getTrack } from '../catalog/music/tracks';
import { moveClip } from '../engine/edit';
import {
  SPARES_PER_VIDEO,
  findSpares,
  keepSpare,
  photoSpare,
} from '../engine/moments';
import { isPhotoUri } from '../engine/photos';
import { PRESETS } from '../engine/presets';
import { gridFor } from '../engine/trim';
import type { MediaEngine } from '../ports/media';
import type { AnalysisService } from '../services/analysis';
import { ANALYSE_AT_ONCE } from '../services/making';
import type { EditStoreApi } from '../state/editStore';
import type { HistoryStoreApi } from '../state/historyStore';
import type { PendingClipsStoreApi } from '../state/pendingClipsStore';
import type { ClipSignals } from '../types/signals';
import type { TimelineClip } from '../types/timeline';

/**
 * Most moments one added video gives: its highlights, the same best parts
 * Best parts shows for it (not just the single best).
 */
export const MOMENTS_PER_ADDED_VIDEO = SPARES_PER_VIDEO;

export type AddedVideos = {
  /** Moments that joined the edit (up to MOMENTS_PER_ADDED_VIDEO per new video). */
  added: number;
  /** Videos that couldn't be read. */
  unreadable: number;
};

/**
 * Adding to an edit without re-making it (Edit video's Add clips, the
 * phone's project bar): new videos are read (cached analysis) and each
 * one's highlights (its best moments, cut on the beat, in its own time
 * order) join the edit as soon as it is read (two analysed at once) (one Undo step per video); a video already in it can give another part where it is
 * dropped on the timeline. With a [pending] store, each incoming video
 * shows as a placeholder until then; one that can't be read stays there,
 * failed, for Retry or Remove.
 */
export type ClipAdder = {
  addVideos: (
    uris: readonly string[],
    onRead?: (done: number, total: number) => void,
  ) => Promise<AddedVideos>;
  /**
   * The best unused part of [uri] (a video of this edit) goes in at gap
   * [at] (0 = before the first clip). Returns its place, or null when the
   * video has no unused part long enough.
   */
  addPartAt: (uri: string, at: number) => number | null;
  /** Reads a failed placeholder's video again. True when its part joined. */
  retryPending: (id: string) => Promise<boolean>;
  /**
   * The video of placeholder [id] (shown while the host downloaded it) is
   * in as [uri]: analyses it in that tile ("45% Analysing") and puts its
   * highlights in. Returns how many moments joined, null if unreadable
   * (the tile stays, failed).
   */
  addPending: (id: string, uri: string) => Promise<number | null>;
  /**
   * A video already read (the making run's, once the user changed the
   * edit): its highlights join the edit in place (one Undo step). Returns
   * how many moments joined.
   */
  join: (signals: ClipSignals) => number;
};

export function createClipAdder({
  edit,
  history,
  analysis,
  pending,
  media,
  mode = () => 'standard',
}: {
  edit: EditStoreApi;
  history: HistoryStoreApi;
  analysis: Pick<AnalysisService, 'analyzeWithCache'>;
  pending?: PendingClipsStoreApi;
  /** Analysis progress, shown on each placeholder ("45% Analysing"). */
  media?: Pick<MediaEngine, 'onAnalyzeProgress'>;
  /** The editing mode now: Standard never ranks by faces. */
  mode?: () => EditingMode;
}): ClipAdder {
  const gridNow = (): number[] => {
    const s = edit.getState();
    const t = s.timeline;
    if (!t) return [];
    return gridFor(
      getTrack(t.music.trackId),
      t.music.startSec,
      s.mode === 'long' || t.snapToBeat === false,
    );
  };

  /** Each video's highlights, put in after its own order. */
  const withMoments = (
    clips: readonly TimelineClip[],
    read: readonly ClipSignals[],
    order: readonly string[],
  ): { clips: TimelineClip[]; added: number } => {
    const s = edit.getState();
    const grid = gridNow();
    let next = [...clips];
    let added = 0;
    for (const sig of read) {
      // Photos (picked here like on Home) go in whole from their start.
      const spares = isPhotoUri(sig.uri)
        ? [photoSpare(sig, PRESETS[s.preset], grid)]
        : findSpares(
            next,
            [sig],
            PRESETS[s.preset],
            grid,
            [],
            MOMENTS_PER_ADDED_VIDEO,
            mode(),
          );
      // Earliest first: each goes in after the one before it.
      for (const spare of spares) {
        const kept = keepSpare(next, grid, spare, order);
        // The analysis picked it, not the user.
        next = kept.clips.map((c, i) =>
          i === kept.index ? { ...c, origin: 'auto' as const } : c,
        );
        added += 1;
      }
    }
    return { clips: next, added };
  };

  /**
   * Reads [uri] and puts its highlights in (one Undo step). Returns how
   * many moments joined, or null when it couldn't be read.
   */
  /** Analyses running now; more wait for a free place (ANALYSE_AT_ONCE). */
  let running = 0;
  const waiting: (() => void)[] = [];
  const place = async (): Promise<void> => {
    if (running < ANALYSE_AT_ONCE) {
      running += 1;
      return;
    }
    // Handed the place of one that finished (running stays the same).
    await new Promise<void>(resolve => waiting.push(resolve));
  };
  const leave = (): void => {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  };
  const analyse = async (
    uri: string,
    id: string | undefined,
  ): ReturnType<AnalysisService['analyzeWithCache']> => {
    await place();
    // Its turn: 0 % ("Waiting" until now).
    if (id) pending?.getState().setProgress(id, 0);
    const stop = media?.onAnalyzeProgress(event => {
      if (id && event.uri === uri) {
        pending?.getState().setProgress(id, event.progress);
      }
    });
    try {
      return await analysis.analyzeWithCache(uri);
    } finally {
      stop?.();
      leave();
    }
  };

  /** Puts a read video's highlights in (one Undo step); how many joined. */
  const join = (signals: ClipSignals): number => {
    const now = edit.getState();
    const timeline = now.timeline;
    if (!timeline || now.signals.some(x => x.uri === signals.uri)) return 0;
    const order = [...now.signals.map(x => x.uri), signals.uri];
    const { clips, added } = withMoments(timeline.clips, [signals], order);
    if (added === 0) return 0;
    history
      .getState()
      .change(
        () => edit.getState().addSources([signals], clips),
        '',
        Date.now(),
        { action: 'add' },
      );
    return added;
  };

  const readOne = async (uri: string, id?: string): Promise<number | null> => {
    const r = await analyse(uri, id).catch(() => null);
    return r ? join(r.signals) : null;
  };

  return {
    join,
    async addVideos(uris, onRead) {
      const s = edit.getState();
      if (!s.timeline) return { added: 0, unreadable: 0 };
      const fresh = uris.filter(
        (u, i) => uris.indexOf(u) === i && !s.signals.some(x => x.uri === u),
      );
      const ids = pending?.getState().start(fresh) ?? [];
      let added = 0;
      let unreadable = 0;
      // Analysed side by side (ANALYSE_AT_ONCE); each joins once it's read.
      let settled = 0;
      await Promise.all(
        fresh.map(async (uri, i) => {
          const got = await readOne(uri, ids[i]);
          if (got === null) {
            unreadable += 1;
            if (ids[i]) pending?.getState().fail(ids[i]);
          } else {
            added += got;
            if (ids[i]) pending?.getState().remove(ids[i]);
          }
          settled += 1;
          onRead?.(settled, fresh.length);
        }),
      );
      return { added, unreadable };
    },

    async retryPending(id) {
      const p = pending?.getState().pending.find(x => x.id === id);
      if (!p || !pending) return false;
      pending.getState().retry(id);
      const got = await readOne(p.uri, id);
      if (got === null) {
        pending.getState().fail(id);
        return false;
      }
      pending.getState().remove(id);
      return got > 0;
    },

    async addPending(id, uri) {
      pending?.getState().analysing(id, uri);
      const got = await readOne(uri, id);
      if (got === null) pending?.getState().fail(id);
      else pending?.getState().remove(id);
      return got;
    },

    addPartAt(uri, at) {
      const s = edit.getState();
      const timeline = s.timeline;
      const signals = s.signals.find(x => x.uri === uri);
      if (!timeline || !signals) return null;
      const grid = gridNow();
      const [spare] = findSpares(
        timeline.clips,
        [signals],
        PRESETS[s.preset],
        grid,
        [],
        1,
        mode(),
      );
      if (!spare) return null;
      const order = s.signals.map(x => x.uri);
      const kept = keepSpare(timeline.clips, grid, spare, order);
      const target = Math.max(0, Math.min(at, kept.clips.length - 1));
      const clips =
        target === kept.index
          ? kept.clips
          : moveClip(kept.clips, grid, kept.index, target) ?? kept.clips;
      history
        .getState()
        .change(() => edit.getState().applyClips(clips), '', Date.now(), {
          action: 'addPart',
          clip: target + 1,
        });
      return target;
    },
  };
}

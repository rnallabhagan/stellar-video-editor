import { createStore, type StoreApi } from 'zustand/vanilla';

/**
 * Videos being added to an open edit (Add clips, a drop, the "+" tile):
 * one placeholder each on the timeline until its analysis is done and its
 * part joins the edit in its place. Not part of the edit or of Undo.
 */
export type PendingClip = {
  /** One per incoming video. */
  id: string;
  uri: string;
  /** 0–1 of the current [stage], or null while unknown (a spinner). */
  progress: number | null;
  /** 'failed': the video couldn't be read (Retry / Remove). */
  status: 'reading' | 'failed';
  /** Shown instead of the name read from [uri] (a video not read yet has none). */
  name?: string;
  /** A picture of the video (the host's thumbnail, or a frame of it). */
  thumbnail?: string | null;
  /**
   * What [progress] counts: the download ("45% Loading"), then the
   * analysis ("45% Analysing"). Default 'analysing'.
   */
  stage?: PendingStage;
  /**
   * While analysing a video still downloading: how much of it is in, 0–1
   * (a fainter bar under the analysis). Absent once it's all in.
   */
  downloaded?: number;
};

export type PendingStage = 'loading' | 'analysing';

/** What a placeholder shows before its video is read. */
export type PendingLook = Pick<PendingClip, 'name' | 'thumbnail' | 'stage'>;

/** A placeholder's width on the timeline, edit seconds (about one part). */
export const PENDING_PART_SEC = 2.5;

export type PendingClipsState = {
  /** In the order they will join, after the edit's last clip. */
  pending: PendingClip[];
  /** New placeholders for [uris] (reading); returns their ids. */
  start: (uris: readonly string[], looks?: readonly PendingLook[]) => string[];
  setProgress: (id: string, progress: number) => void;
  /** Download progress: the tile's own while loading, else [downloaded]. */
  setDownload: (id: string, fraction: number) => void;
  /** Downloaded as [uri]: waits for its analysis (progress null). */
  analysing: (id: string, uri: string) => void;
  fail: (id: string) => void;
  /** Reading again (Retry): downloading again with [stage] 'loading'. */
  retry: (id: string, stage?: PendingStage) => void;
  /** Gone: its part joined the edit, or the user removed it. */
  remove: (id: string) => void;
};

export type PendingClipsStoreApi = StoreApi<PendingClipsState>;

/** [clip] with its download done (no fainter bar). */
function allIn(clip: PendingClip): PendingClip {
  const copy = { ...clip };
  delete copy.downloaded;
  return copy;
}

export function createPendingClipsStore(): PendingClipsStoreApi {
  let next = 0;
  const patch = (
    list: PendingClip[],
    id: string,
    change: Partial<PendingClip>,
  ): PendingClip[] => list.map(p => (p.id === id ? { ...p, ...change } : p));
  return createStore<PendingClipsState>()((set, get) => ({
    pending: [],
    start: (uris, looks) => {
      const added = uris.map(
        (uri, i): PendingClip => ({
          id: `pending-${(next += 1)}`,
          uri,
          progress: null,
          status: 'reading',
          ...looks?.[i],
        }),
      );
      set({ pending: [...get().pending, ...added] });
      return added.map(p => p.id);
    },
    setProgress: (id, progress) => {
      const now = get().pending.find(p => p.id === id);
      const value = Math.min(1, Math.max(0, progress));
      // Forward only, in whole percents (fewer redraws).
      if (!now || now.status !== 'reading') return;
      if (now.progress !== null && value < now.progress + 0.01 && value < 1) {
        return;
      }
      set({ pending: patch(get().pending, id, { progress: value }) });
    },
    setDownload: (id, fraction) => {
      const now = get().pending.find(p => p.id === id);
      if (!now || now.status !== 'reading') return;
      if (now.stage === 'loading') {
        get().setProgress(id, fraction);
        return;
      }
      const value = Math.min(1, Math.max(0, fraction));
      if (value >= 1) {
        if (now.downloaded === undefined) return;
        const rest = allIn(now);
        set({ pending: get().pending.map(p => (p.id === id ? rest : p)) });
        return;
      }
      if (now.downloaded !== undefined && value < now.downloaded + 0.01) {
        return;
      }
      set({ pending: patch(get().pending, id, { downloaded: value }) });
    },
    analysing: (id, uri) =>
      set({
        pending: patch(get().pending, id, {
          uri,
          stage: 'analysing',
          // "Waiting" until its analysis starts (a few run at once).
          progress: null,
        }),
      }),
    fail: id =>
      set({ pending: patch(get().pending, id, { status: 'failed' }) }),
    retry: (id, stage) => {
      const now = get().pending.find(p => p.id === id);
      if (!now) return;
      const rest = allIn(now);
      set({
        pending: get().pending.map(p =>
          p.id === id
            ? {
                ...rest,
                status: 'reading' as const,
                progress: null,
                // A video never downloaded loads again; a read one is analysed.
                stage:
                  stage ?? (now.stage === 'loading' ? 'loading' : 'analysing'),
              }
            : p,
        ),
      });
    },
    remove: id => set({ pending: get().pending.filter(p => p.id !== id) }),
  }));
}

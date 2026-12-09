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
  /** 0–1 when the analysis reports progress, else null (a spinner). */
  progress: number | null;
  /** 'failed': the video couldn't be read (Retry / Remove). */
  status: 'reading' | 'failed';
  /** Shown instead of the name read from [uri] (a video not read yet has none). */
  name?: string;
  /** A picture of the video (the host's thumbnail, or a frame of it). */
  thumbnail?: string | null;
  /** Still downloading: [progress] is the download, shown as "Loading 45%". */
  loading?: boolean;
};

/** A placeholder's width on the timeline, edit seconds (about one part). */
export const PENDING_PART_SEC = 2.5;

export type PendingClipsState = {
  /** In the order they will join, after the edit's last clip. */
  pending: PendingClip[];
  /** New placeholders for [uris] (reading); returns their ids. */
  start: (uris: readonly string[]) => string[];
  setProgress: (id: string, progress: number) => void;
  fail: (id: string) => void;
  /** Reading again (Retry). */
  retry: (id: string) => void;
  /** Gone: its part joined the edit, or the user removed it. */
  remove: (id: string) => void;
};

export type PendingClipsStoreApi = StoreApi<PendingClipsState>;

export function createPendingClipsStore(): PendingClipsStoreApi {
  let next = 0;
  const patch = (
    list: PendingClip[],
    id: string,
    change: Partial<PendingClip>,
  ): PendingClip[] => list.map(p => (p.id === id ? { ...p, ...change } : p));
  return createStore<PendingClipsState>()((set, get) => ({
    pending: [],
    start: uris => {
      const added = uris.map(uri => ({
        id: `pending-${(next += 1)}`,
        uri,
        progress: null,
        status: 'reading' as const,
      }));
      set({ pending: [...get().pending, ...added] });
      return added.map(p => p.id);
    },
    setProgress: (id, progress) =>
      set({
        pending: patch(get().pending, id, {
          progress: Math.min(1, Math.max(0, progress)),
        }),
      }),
    fail: id =>
      set({ pending: patch(get().pending, id, { status: 'failed' }) }),
    retry: id =>
      set({
        pending: patch(get().pending, id, {
          status: 'reading',
          progress: null,
        }),
      }),
    remove: id => set({ pending: get().pending.filter(p => p.id !== id) }),
  }));
}

import { createStore, type StoreApi } from 'zustand/vanilla';

/**
 * One of the host's videos from the moment the editor opens: loading (its
 * download), failed (Retry / Remove), or handed over to the edit once it is
 * read (the edit's own placeholders take over from there).
 */
export type IncomingVideo = {
  /** The input's id (the host's, or one the editor made). */
  id: string;
  name: string;
  /** The host's picture of it (`thumbnailUrl`), if it gave one. */
  thumbnail: string | null;
  /** Its length, seconds: the host's hint until the video is read; null if unknown. */
  durationSec: number | null;
  /**
   * Download progress 0–1, or null while unknown (a spinner). It goes on
   * after the video is handed over: the analysis reads it as it comes in.
   */
  progress: number | null;
  status: 'loading' | 'failed' | 'handed';
  /** Its uri in the media library once read. */
  uri: string | null;
};

export type IncomingState = {
  /** In the host's order. */
  videos: IncomingVideo[];
  start: (
    videos: readonly Pick<
      IncomingVideo,
      'id' | 'name' | 'thumbnail' | 'durationSec'
    >[],
  ) => void;
  setProgress: (id: string, progress: number) => void;
  /** Read: handed to the edit as [uri]. */
  hand: (id: string, uri: string) => void;
  fail: (id: string) => void;
  /** Loading again from the start (Retry). */
  again: (id: string) => void;
  /** The user's Retry: reads a failed video again (mount sets it). */
  retry: (id: string) => void;
  /** Drops a failed video (the user's Remove). */
  remove: (id: string) => void;
};

export type IncomingStoreApi = StoreApi<IncomingState>;

/** Still downloading, handed over (being analysed) or not. */
export function isDownloading(video: IncomingVideo): boolean {
  return (
    video.status === 'loading' ||
    (video.status === 'handed' && video.progress !== null && video.progress < 1)
  );
}

/** Videos still on their way in: how many, for "Waiting for 3 videos…". */
export function waitingCount(state: Pick<IncomingState, 'videos'>): number {
  return state.videos.filter(isDownloading).length;
}

export function createIncomingStore(): IncomingStoreApi {
  const patch = (
    list: IncomingVideo[],
    id: string,
    change: Partial<IncomingVideo>,
  ): IncomingVideo[] => list.map(v => (v.id === id ? { ...v, ...change } : v));
  return createStore<IncomingState>()((set, get) => ({
    videos: [],
    start: videos =>
      set({
        videos: [
          ...get().videos,
          ...videos.map(v => ({
            ...v,
            progress: null,
            status: 'loading' as const,
            uri: null,
          })),
        ],
      }),
    setProgress: (id, progress) => {
      const now = get().videos.find(v => v.id === id);
      const next = Math.min(1, Math.max(0, progress));
      // Only forward, a step of a whole percent at least (fewer redraws).
      if (!now || now.status === 'failed') return;
      if (now.progress !== null && next < now.progress + 0.01 && next < 1) {
        return;
      }
      set({ videos: patch(get().videos, id, { progress: next }) });
    },
    hand: (id, uri) =>
      set({
        videos: patch(get().videos, id, { status: 'handed', uri }),
      }),
    fail: id => set({ videos: patch(get().videos, id, { status: 'failed' }) }),
    again: id =>
      set({
        videos: patch(get().videos, id, { status: 'loading', progress: null }),
      }),
    retry: () => undefined,
    remove: id => set({ videos: get().videos.filter(v => v.id !== id) }),
  }));
}

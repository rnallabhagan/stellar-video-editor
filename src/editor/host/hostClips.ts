import { createStore, type StoreApi } from 'zustand/vanilla';

/** One of the host's videos, as the Making video screen lists it. */
export type HostClip = {
  uri: string;
  name: string;
  /** A frame from the video (data URL), once one is read. */
  thumbnail: string | null;
};

export type HostClipsState = {
  /** In the order the host passed them. */
  clips: HostClip[];
  /** Adds videos (ignores uris already listed). */
  add: (videos: readonly { uri: string; name: string }[]) => void;
  /** Sets a video's thumbnail. */
  setThumbnail: (uri: string, thumbnail: string) => void;
};

export type HostClipsStoreApi = StoreApi<HostClipsState>;

export function createHostClips(): HostClipsStoreApi {
  return createStore<HostClipsState>()(set => ({
    clips: [],
    add: videos =>
      set(state => {
        const known = new Set(state.clips.map(c => c.uri));
        const added = videos
          .filter(v => !known.has(v.uri))
          .map(v => ({ uri: v.uri, name: v.name, thumbnail: null }));
        return added.length ? { clips: [...state.clips, ...added] } : state;
      }),
    setThumbnail: (uri, thumbnail) =>
      set(state => ({
        clips: state.clips.map(c => (c.uri === uri ? { ...c, thumbnail } : c)),
      })),
  }));
}

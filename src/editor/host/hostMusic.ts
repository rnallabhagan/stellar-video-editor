import {
  HOST_TRACK_PREFIX,
  registerTrack,
  unregisterTrack,
} from 'stellar-core/catalog/music/tracks';
import { autoMusicStart } from 'stellar-core/engine/beats';
import { beatsAreSure, type Track } from 'stellar-core/types/music';
import {
  errorCodeOf,
  type BeatHints,
  type MediaBlob,
  type SongAnalysis,
  type SongFacts,
  type SongOptions,
} from 'stellar-media-web';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { EditorError, isEditorError } from '../../errors';
import { editorCodeOf } from './errorCodes';
import type { MediaLibrary } from './mediaLibrary';

/** A song the host handed over, its file ready to read. */
export type HostSong = {
  file: MediaBlob;
  /** The host's id for it: the same id again is the same song. */
  id?: string;
  title: string;
  artist?: string;
  /** Beat times the host already knows: then they aren't looked for. */
  hints?: BeatHints;
};

export type SongLimits = {
  /** Longer songs are refused. */
  maxAudioDurationSec: number;
  /** Bigger files are refused. */
  maxAudioSizeBytes: number;
};

export const DEFAULT_SONG_LIMITS: SongLimits = {
  maxAudioDurationSec: 600,
  maxAudioSizeBytes: 100 * 1024 * 1024,
};

/**
 * Songs kept per editor ("Your music"). The oldest one not in the edit is
 * let go beyond this, so memory stays bounded however many songs the user
 * tries from a big library.
 */
export const MAX_HOST_TRACKS = 30;

/** A start point leaves at least this much of the song, seconds. */
const MIN_LEFT_SEC = 5;

export type HostMusicState = {
  /** The host's songs, most recently added first. */
  tracks: readonly Track[];
};

export interface HostMusic {
  readonly store: StoreApi<HostMusicState>;
  /**
   * Reads, checks and analyses a song, then offers it as a track. The
   * same host id again gives the track it already has. Rejects with an
   * EditorError (with the song's `inputId`).
   */
  add(
    song: HostSong,
    options?: { signal?: AbortSignal; onProgress?: (fraction: number) => void },
  ): Promise<Track>;
  /**
   * Moves a song's start point (Start at) to the downbeat nearest
   * [sec], or the whole second without a sure beat. Returns the track as
   * it is now (unchanged for an unknown id).
   */
  setStart(id: string, sec: number): Track | null;
  /** Lets go of every song (the editor is closing). */
  clear(): void;
}

export type HostMusicOptions = {
  library: MediaLibrary;
  /** Length and decodability, from the song's headers. */
  facts: (file: MediaBlob) => Promise<SongFacts>;
  /** Beats and loudness of the song at a library uri (in the analysis worker). */
  analyze: (
    uri: string,
    options: SongOptions,
    onProgress?: (fraction: number) => void,
  ) => Promise<SongAnalysis>;
  /** Track ids the edit uses now: never let go. */
  inUse: () => readonly string[];
  limits?: SongLimits;
  /** Problems the editor carries on after (unusable beat hints). */
  report?: (error: EditorError) => void;
  maxTracks?: number;
};

export function createHostMusic(options: HostMusicOptions): HostMusic {
  const { library, facts, analyze, inUse } = options;
  const limits = options.limits ?? DEFAULT_SONG_LIMITS;
  const maxTracks = options.maxTracks ?? MAX_HOST_TRACKS;
  const store = createStore<HostMusicState>()(() => ({ tracks: [] }));
  /** Songs being added, by host id: asking again waits for the same one. */
  const adding = new Map<string, Promise<Track>>();
  /** One analysis at a time: the worker also analyses the clips. */
  let queue: Promise<unknown> = Promise.resolve();
  let closed = false;

  const letGo = (track: Track): void => {
    unregisterTrack(track.id);
    library.remove(track.audioUri);
  };

  const keep = (track: Track): void => {
    const others = store.getState().tracks.filter(t => t.id !== track.id);
    const tracks = [track, ...others];
    const used = new Set(inUse());
    // Over the limit: let go of the oldest songs the edit doesn't use.
    for (let i = tracks.length - 1; tracks.length > maxTracks && i > 0; i--) {
      if (used.has(tracks[i].id)) continue;
      letGo(tracks[i]);
      tracks.splice(i, 1);
    }
    store.setState({ tracks });
  };

  const fail = (song: HostSong, error: unknown): EditorError => {
    if (isEditorError(error)) return error;
    const code = editorCodeOf(errorCodeOf(error));
    const why =
      code === 'E_UNSUPPORTED_CODEC'
        ? 'this browser can’t play its format'
        : code === 'E_URI_ACCESS'
        ? 'it couldn’t be read'
        : code === 'E_CANCELLED'
        ? 'it was cancelled'
        : 'it isn’t a song the editor can read';
    return new EditorError(code, `“${song.title}” can’t be used: ${why}.`, {
      inputId: song.id,
      cause: error,
    });
  };

  const tooLarge = (song: HostSong, what: string): EditorError =>
    new EditorError(
      'E_FILE_TOO_LARGE',
      `“${song.title}” can’t be used: ${what}.`,
      { inputId: song.id },
    );

  const read = async (
    song: HostSong,
    signal: AbortSignal | undefined,
    onProgress: ((fraction: number) => void) | undefined,
  ): Promise<Track> => {
    const stop = (): void => {
      if (closed || signal?.aborted) {
        throw new EditorError('E_CANCELLED', 'The song was not added.', {
          inputId: song.id,
        });
      }
    };
    if (song.file.size > limits.maxAudioSizeBytes) {
      throw tooLarge(
        song,
        `it is bigger than ${Math.round(
          limits.maxAudioSizeBytes / 1024 ** 2,
        )} MB`,
      );
    }
    const { durationSec } = await facts(song.file);
    if (durationSec > limits.maxAudioDurationSec) {
      throw tooLarge(
        song,
        `it is longer than ${Math.round(
          limits.maxAudioDurationSec / 60,
        )} minutes`,
      );
    }
    stop();
    const uri = await library.add({
      file: song.file,
      name: song.title,
      ...(song.id === undefined ? {} : { id: `audio:${song.id}` }),
    });
    try {
      const run = queue.then(() => {
        stop();
        return analyze(uri, { hints: song.hints }, onProgress);
      });
      queue = run.catch(() => undefined);
      const analysis = await run;
      stop();
      if (song.hints && analysis.hintProblem) {
        options.report?.(
          new EditorError(
            'E_INVALID_INPUT',
            `The beats given for “${song.title}” weren’t used (${analysis.hintProblem}); they were found from the sound.`,
            { inputId: song.id },
          ),
        );
      }
      const found: Track = {
        id: HOST_TRACK_PREFIX + uri.slice(uri.indexOf(':') + 1),
        title: song.title,
        bpm: analysis.bpm,
        beats: analysis.beats,
        downbeats: analysis.downbeats,
        durationSec: analysis.durationSec,
        audioUri: uri,
        source: 'host',
        ...(song.id === undefined ? {} : { inputId: song.id }),
        ...(song.artist === undefined ? {} : { artist: song.artist }),
        confidence: analysis.confidence,
        loudness: analysis.loudness,
      };
      const track: Track = {
        ...found,
        startSec: autoMusicStart(found, beatsAreSure(found)),
      };
      registerTrack(track);
      keep(track);
      return track;
    } catch (error) {
      library.remove(uri);
      throw error;
    }
  };

  return {
    store,
    async add(song, { signal, onProgress } = {}) {
      if (closed) throw new EditorError('E_CANCELLED', 'The editor closed.');
      const known =
        song.id === undefined
          ? undefined
          : store.getState().tracks.find(t => t.inputId === song.id);
      if (known) {
        keep(known);
        return known;
      }
      const key = song.id;
      const running = key === undefined ? undefined : adding.get(key);
      if (running) return running;
      const job = read(song, signal, onProgress).catch((error: unknown) => {
        throw fail(song, error);
      });
      if (key !== undefined) {
        adding.set(key, job);
        void job.then(
          () => adding.delete(key),
          () => adding.delete(key),
        );
      }
      return job;
    },
    setStart(id, sec) {
      const track = store.getState().tracks.find(t => t.id === id);
      if (!track) return null;
      const last = Math.max(0, track.durationSec - MIN_LEFT_SEC);
      const wanted = Math.min(Math.max(0, sec), last);
      let start = Math.round(wanted);
      if (beatsAreSure(track)) {
        start = track.downbeats.reduce(
          (best, d) =>
            d <= last && Math.abs(d - wanted) < Math.abs(best - wanted)
              ? d
              : best,
          track.downbeats[0] ?? 0,
        );
      }
      if (start === track.startSec) return track;
      const moved: Track = { ...track, startSec: start };
      registerTrack(moved);
      store.setState({
        tracks: store.getState().tracks.map(t => (t.id === id ? moved : t)),
      });
      return moved;
    },
    clear() {
      closed = true;
      for (const track of store.getState().tracks) letGo(track);
      store.setState({ tracks: [] });
      adding.clear();
    },
  };
}

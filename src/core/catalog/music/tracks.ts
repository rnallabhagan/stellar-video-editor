import type { Track } from '../../types/music';
import { CATALOG } from './catalog';
import { TEST_TRACK } from './testTrack';

/** Tracks the user can pick (music picker). */
export const TRACKS: readonly Track[] = CATALOG;

/** Uplifting by default (owner, 2026-12-02): an upbeat, hopeful track for any edit. */
export const DEFAULT_TRACK_ID = 'komiku-the-journey-begins';

/** Prefix of the ids of the host's songs: `host-audio:<id>`. */
export const HOST_TRACK_PREFIX = 'host-audio:';

/**
 * The host's songs in use by open editors, by id. Each editor adds the
 * songs it has analysed and removes them when it closes; ids are unique
 * per editor, so two editors on one page don't mix them up.
 */
const hostTracks = new Map<string, Track>();

/** Makes [track] (a host song) known to `getTrack` until it's removed. */
export function registerTrack(track: Track): void {
  if (!track.id.startsWith(HOST_TRACK_PREFIX)) {
    throw new Error(`A host song's id must start with ${HOST_TRACK_PREFIX}`);
  }
  hostTracks.set(track.id, track);
}

export function unregisterTrack(id: string): void {
  hostTracks.delete(id);
}

export const isHostTrackId = (id: string): boolean =>
  id.startsWith(HOST_TRACK_PREFIX);

/**
 * The track with [id], or the default one if it's no longer bundled (or
 * a host song that was let go). The old 120 BPM test track still
 * resolves so edits saved with it keep their music; it is not offered in
 * the picker.
 */
export function getTrack(id: string): Track {
  const host = hostTracks.get(id);
  if (host) return host;
  if (id === TEST_TRACK.id) return TEST_TRACK;
  return (
    TRACKS.find(t => t.id === id) ??
    TRACKS.find(t => t.id === DEFAULT_TRACK_ID) ??
    TEST_TRACK
  );
}

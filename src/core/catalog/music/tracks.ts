import type { Track } from '../../types/music';
import { CATALOG } from './catalog';
import { TEST_TRACK } from './testTrack';

/** Tracks the user can pick (music picker, §14b). */
export const TRACKS: readonly Track[] = CATALOG;

/** Uplifting by default (owner, 2026-12-02): an upbeat, hopeful track for any edit. */
export const DEFAULT_TRACK_ID = 'komiku-the-journey-begins';

/**
 * The track with [id], or the default one if it's no longer bundled.
 * The old 120 BPM test track still resolves so edits saved with it keep
 * their music; it is not offered in the picker.
 */
export function getTrack(id: string): Track {
  if (id === TEST_TRACK.id) return TEST_TRACK;
  return (
    TRACKS.find(t => t.id === id) ??
    TRACKS.find(t => t.id === DEFAULT_TRACK_ID) ??
    TEST_TRACK
  );
}

import { TRACK_MOODS, type Track, type TrackMood } from '../types/music';

export type MusicSection = { mood: TrackMood; data: Track[] };

/**
 * Tracks grouped by mood in TRACK_MOODS order, keeping catalog order
 * inside each group. Tracks without a mood go to the last group; empty
 * groups are left out.
 */
export function musicSections(tracks: readonly Track[]): MusicSection[] {
  const fallback = TRACK_MOODS[TRACK_MOODS.length - 1];
  return TRACK_MOODS.map(mood => ({
    mood,
    data: tracks.filter(t => (t.mood ?? fallback) === mood),
  })).filter(s => s.data.length > 0);
}

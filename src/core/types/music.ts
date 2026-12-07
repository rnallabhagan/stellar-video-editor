/**
 * A bundled music track and its beat grid (CLAUDE.md §9.6). The grid JSON
 * is produced offline by a tool in tools/ and shipped with the audio.
 */
export type Track = {
  id: string;
  title: string;
  bpm: number;
  /** Every beat, seconds from the start of the audio, ascending. */
  beats: number[];
  /** Beats that start a bar (a subset of `beats`). */
  downbeats: number[];
  durationSec: number;
  /** Where the renderer finds the audio (bundled asset URI). */
  audioUri: string;
  /** Group in the music sheet. */
  mood?: TrackMood;
  /** Who made it and under which license (§14b, Music credits screen). */
  credit?: TrackCredit;
};

/** Music sheet sections, in display order. */
export const TRACK_MOODS = ['upbeat', 'chill'] as const;
export type TrackMood = (typeof TRACK_MOODS)[number];

/** License and source of a bundled track. Only CC0 or CC BY (§14b). */
export type TrackCredit = {
  artist: string;
  license: 'CC0 1.0' | 'CC BY 3.0' | 'CC BY 4.0';
  licenseUrl: string;
  /** Page the track was downloaded from. */
  sourceUrl: string;
  /** True when we changed the audio beyond format conversion (CC BY needs it noted). */
  modified: boolean;
};

/** Beat grid JSON written by `npm run beats` (tools/beats/cli.ts). */
export type BeatGrid = {
  id: string;
  bpm: number;
  beats: number[];
  downbeats: number[];
  durationSec: number;
};

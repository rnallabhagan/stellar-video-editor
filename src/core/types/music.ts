/**
 * A music track and its beat grid. Bundled tracks ship with the editor,
 * their grids made offline; the host's songs are analysed when picked.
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
  /** Who made it and under which license (Music credits screen). */
  credit?: TrackCredit;
  /** Where it comes from. Default: bundled with the editor. */
  source?: 'bundled' | 'host';
  /** The host's id for the song (host songs), for errors and its picker. */
  inputId?: string;
  /** Who made it, as the host names it (host songs). */
  artist?: string;
  /**
   * 0–1: how sure the beats are (host songs; bundled grids are sure).
   * Below MIN_BEAT_CONFIDENCE, edits cut freely instead of on the beats.
   */
  confidence?: number;
  /** Loudness (RMS, 0–1) per whole second (host songs). */
  loudness?: number[];
  /**
   * Where edits start in the song, seconds (host songs: its loudest part,
   * or where the user set it). Default: the first downbeat.
   */
  startSec?: number;
};

/** Below this confidence, a track's beats aren't followed (free cuts). */
export const MIN_BEAT_CONFIDENCE = 0.3;

/** The track's beats can be cut on. */
export function beatsAreSure(track: Track): boolean {
  return (
    (track.confidence ?? 1) >= MIN_BEAT_CONFIDENCE && track.beats.length > 1
  );
}

/** Music sheet sections, in display order. */
export const TRACK_MOODS = ['upbeat', 'chill'] as const;
export type TrackMood = (typeof TRACK_MOODS)[number];

/** License and source of a bundled track. Only CC0 or CC BY. */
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

// Public API types: the contract with the host app.
// Any change here is a SemVer decision recorded in CHANGELOG.md.

/** Fields shared by every video input. */
export interface InputBase {
  /** Host's stable id, echoed back in errors and events. Default: generated. Must be unique. */
  id?: string;
  /** Display name. Default: `File.name`, else the URL's last path segment, else "Video n". */
  name?: string;
  /**
   * A picture of the video (`https:`, `blob:` or `data:` URL), shown on its
   * placeholder in the timeline while it loads. Default: none until the
   * editor reads a frame itself.
   */
  thumbnailUrl?: string;
  /** The video's length in seconds, if you know it: shown on its placeholder until the editor reads it. */
  durationSec?: number;
  /**
   * The file's size in bytes, if you know it. Lets the editor show download
   * progress when the response has no `Content-Length`. For a `url` input it
   * is also needed when a cross-origin server doesn't expose `Content-Range`
   * (Access-Control-Expose-Headers).
   */
  sizeBytes?: number;
}

/** A video already on the device: file picker, drag-drop, IndexedDB, camera capture. */
export interface FileInput extends InputBase {
  type: 'file';
  file: Blob;
}

/** A video in the host's storage, streamed with HTTP Range requests. */
export interface UrlInput extends InputBase {
  type: 'url';
  /**
   * `https:` or `blob:` only. An `https:` video is read in byte ranges as
   * it's needed (HTTP Range requests), or whole if the server doesn't
   * answer ranges.
   */
  url: string;
  /** Static headers, or a function called before each request (for short-lived tokens). */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /** Default `'omit'`. */
  credentials?: RequestCredentials;
}

/**
 * A video the host fetches itself (own SDK, auth, decryption). `load` is
 * called once when the editor mounts, and again only if the user presses
 * Retry after it failed.
 */
export interface LoaderInput extends InputBase {
  type: 'loader';
  name: string;
  /**
   * Resolves with the video. Report download progress with
   * `onProgress(fraction)` (0–1), or resolve with a `Response` and the
   * editor reads its body itself, showing progress from `Content-Length`
   * (or `sizeBytes`).
   */
  load: (
    signal: AbortSignal,
    onProgress?: (fraction: number) => void,
  ) => Promise<Blob | Response>;
}

/** One video from the host. A bare `File` / `Blob` is shorthand for `{ type: 'file', file }`. */
export type VideoInput = File | Blob | FileInput | UrlInput | LoaderInput;

/** Beat times you already know for a song: the editor then doesn't look for them. */
export interface BeatHints {
  /** Every beat, seconds from the start of the audio, ascending. At least 8. */
  beats: readonly number[];
  /** Beats that start a bar (each one of `beats`). Default: every 4th beat. */
  downbeats?: readonly number[];
  bpm?: number;
}

/** What the editor shows for a song. */
export interface SongFields {
  /** Shown in the music list. Default: the input's `name`. */
  title?: string;
  artist?: string;
  /** Beat times you already know (skips beat detection). */
  beats?: BeatHints;
}

/**
 * One song from the host: the same kinds as a video, plus a title, an
 * artist and optional beat times. MP3, AAC (M4A), Opus or WAV, up to 10
 * minutes and 100 MB.
 */
export type AudioInput =
  | File
  | Blob
  | (FileInput & SongFields)
  | (UrlInput & SongFields)
  | (LoaderInput & SongFields);

/** What the editor asks the host's picker for (`onRequestFiles`, `onRequestMusic`). */
export interface MediaRequest {
  kind: 'video' | 'audio';
  /** How many more items fit: for videos, `maxFiles` minus the clips already in; 1 for audio. */
  maxCount: number;
  /** The ids (yours) of items already in the edit, so your picker can mark or hide them. */
  selectedIds: readonly string[];
  /** Aborts when the user cancels or the editor closes: close your picker then. */
  signal: AbortSignal;
}

/** Limits the host may lower (never raise). */
export interface InputLimits {
  /** 1–20. Default 20. */
  maxFiles?: number;
  maxFileSizeBytes?: number;
  /** Longer videos are left out (E_FILE_TOO_LARGE). At most 3600, the default. */
  maxDurationSec?: number;
  /** Longer songs are refused (E_FILE_TOO_LARGE). At most 600, the default. */
  maxAudioDurationSec?: number;
  /** Bigger song files are refused. At most 100 MB, the default. */
  maxAudioSizeBytes?: number;
}

export type EditorErrorCode =
  | 'E_UNSUPPORTED_BROWSER'
  | 'E_NO_FILES'
  | 'E_TOO_MANY_FILES'
  | 'E_INVALID_INPUT'
  /** Over `maxFileSizeBytes`, or longer than `maxDurationSec`. */
  | 'E_FILE_TOO_LARGE'
  | 'E_URI_ACCESS'
  | 'E_DECODE'
  | 'E_UNSUPPORTED_CODEC'
  | 'E_NO_MOMENTS'
  | 'E_RENDER'
  | 'E_NO_ENCODER'
  | 'E_STALLED'
  | 'E_OOM'
  | 'E_ASSETS'
  | 'E_CANCELLED';

/** How the editor makes and shows the video. Read once, when it mounts. */
export interface EditorConfig {
  /** 'reel' (short, cut on the beat) or 'long' (keeps the story). Default 'reel'. */
  type?: 'reel' | 'long';
  /** The video's shape; 'auto' follows the clips. Default 'auto'. */
  aspect?: 'auto' | '9:16' | '16:9' | '1:1' | '4:5';
  /** Length of a reel in seconds. Default 30. */
  lengthSec?: 15 | 30 | 60;
  /** What the cut looks for. Default 'action'. */
  style?: 'action' | 'people' | 'scenic';
  /** Export quality. Default '1080p'. */
  quality?: '720p' | '1080p';
  /** Export frame rate; 'auto' follows the clips. Default 'auto'. */
  frameRate?: 'auto' | 30 | 60;
  /** Default 'night'. 'system' follows the device. */
  theme?: 'night' | 'light' | 'system';
  /** Default 'standard'. 'advanced' adds face checks (slower, a larger download). */
  editingMode?: 'standard' | 'advanced';
  /** Where the host serves the editor's assets (fonts, music). Default '/stellar/'. */
  assetsUrl?: string;
  /** The exported file's name, without '.mp4'. Default: the edit's title. */
  fileName?: string;
  /** Limits the host may lower (never raise). */
  limits?: InputLimits;
  /**
   * Your songs, offered under "Your music" from the start (at most 10).
   * Each is read and analysed in the background once the edit is made;
   * one that can't be used goes to `onError` with its `inputId`.
   */
  music?: readonly AudioInput[];
}

/** The exported video, as `onExport` receives it. */
export interface ExportResult {
  /** An MP4 (H.264 video, AAC audio). */
  blob: Blob;
  fileName: string;
  durationSec: number;
  width: number;
  height: number;
}

/** Why the editor closed. */
export type CloseReason = 'user' | 'cancelled' | 'failed' | 'exported';

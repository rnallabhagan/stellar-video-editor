// Public API types: the contract with the host app.
// Any change here is a SemVer decision recorded in CHANGELOG.md.

/** Fields shared by every video input. */
export interface InputBase {
  /** Host's stable id, echoed back in errors and events. Default: generated. Must be unique. */
  id?: string;
  /** Display name. Default: `File.name`, else the URL's last path segment, else "Video n". */
  name?: string;
}

/** A video already on the device: file picker, drag-drop, IndexedDB, camera capture. */
export interface FileInput extends InputBase {
  type: 'file';
  file: Blob;
}

/** A video in the host's storage, streamed with HTTP Range requests. */
export interface UrlInput extends InputBase {
  type: 'url';
  /** `https:` or `blob:` only. */
  url: string;
  /** Static headers, or a function called before each request (for short-lived tokens). */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /** Default `'omit'`. */
  credentials?: RequestCredentials;
  /** Optional size hint in bytes; saves a HEAD request. */
  sizeBytes?: number;
}

/** A video the host fetches itself (own SDK, auth, decryption). `load` is called at most once per mount. */
export interface LoaderInput extends InputBase {
  type: 'loader';
  name: string;
  load: (signal: AbortSignal) => Promise<Blob>;
}

/** One video from the host. A bare `File` / `Blob` is shorthand for `{ type: 'file', file }`. */
export type VideoInput = File | Blob | FileInput | UrlInput | LoaderInput;

/** Limits the host may lower (never raise). */
export interface InputLimits {
  /** 1–20. Default 20. */
  maxFiles?: number;
  maxFileSizeBytes?: number;
  maxDurationSec?: number;
}

export type EditorErrorCode =
  | 'E_UNSUPPORTED_BROWSER'
  | 'E_NO_FILES'
  | 'E_TOO_MANY_FILES'
  | 'E_INVALID_INPUT'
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

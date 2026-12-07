import type { Project } from '../types/project';
import type { ClipSignals } from '../types/signals';

/**
 * Storage ports (docs/ARCHITECTURE.md §2). Adapters: SQLite on the phone
 * (apps/mobile/src/storage), IndexedDB on the web (apps/web/src/storage).
 * Records keep the same shape on every platform (CLAUDE.md §7).
 */

/** Saved edits for Home's Recent edits and for reopening (CLAUDE.md §7). */
export interface ProjectRepository {
  /** Most recently changed first. */
  list(limit?: number): Promise<Project[]>;
  get(id: string): Promise<Project | null>;
  /**
   * Inserts the project or updates every field of a saved one, except
   * `exportedAt`, which only `markExported` sets: a save after an export
   * never turns the edit back into a draft.
   */
  save(project: Project): Promise<void>;
  /** Records that the edit was just saved as a video. */
  markExported(id: string, exportedAt: number): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Analysed signals per clip, keyed by `analysisKey` (CLAUDE.md §4 rule 2). */
export interface AnalysisCache {
  /** Cached signals for the key, or null if this clip hasn't been analysed. */
  get(key: string): Promise<ClipSignals | null>;
  /** Stores (or replaces) the signals for the key. */
  save(
    key: string,
    signals: ClipSignals,
    displayName: string | null,
  ): Promise<void>;
  /** Fills in the file name for entries cached before names were stored. */
  rememberDisplayName(key: string, displayName: string | null): Promise<void>;
  /** The file name last seen for a clip, or null (Relink names lost clips). */
  lastDisplayName(uri: string): Promise<string | null>;
}

/** Small app settings (theme mode…), as strings. */
export interface SettingsRepository {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

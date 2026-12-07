import { createStore, type StoreApi } from 'zustand/vanilla';

import {
  snapshotEdit,
  type EditSnapshot,
  type EditStoreApi,
} from './editStore';

/** Undo steps kept (§3.2 Studio: last 20). */
export const UNDO_LIMIT = 20;
/** Changes with the same key this close together (one drag) share one Undo. */
export const COALESCE_MS = 1500;

/**
 * What a change was, for "Undo trim clip 3" (the app puts it into words):
 * an action name and, for a clip's change, its 1-based number.
 */
export type HistoryLabel = { action: string; clip?: number };

export type HistoryState = {
  /** Edits before each change, oldest first. */
  past: EditSnapshot[];
  /** What Undo took back, for Redo; any new change clears it. */
  future: EditSnapshot[];
  /** What each step in `past` / `future` was (null: not said). */
  pastLabels: (HistoryLabel | null)[];
  futureLabels: (HistoryLabel | null)[];
  lastKey: string;
  lastAt: number;
  /**
   * Remembers the edit before a change and then makes it (§3.2: Undo
   * covers every tool, on Your edit and Timeline alike).
   */
  change: (
    apply: () => void,
    key?: string,
    now?: number,
    label?: HistoryLabel | null,
  ) => void;
  /** Puts the last change back; false if there was nothing to undo. */
  undo: () => boolean;
  redo: () => boolean;
  /** Replaces the undo steps (Edit moments Cancel puts them back). */
  setPast: (past: EditSnapshot[]) => void;
  /** A new edit, or steps that no longer apply (relink). */
  clear: () => void;
};

const keep = <T>(list: T[], next: T): T[] => [
  ...list.slice(1 - UNDO_LIMIT),
  next,
];

export type HistoryStoreApi = StoreApi<HistoryState>;

/** One Undo / Redo history for the edit being worked on in [edit]. */
export function createHistoryStore(edit: EditStoreApi): HistoryStoreApi {
  return createStore<HistoryState>()((set, get) => ({
    past: [],
    future: [],
    pastLabels: [],
    futureLabels: [],
    lastKey: '',
    lastAt: 0,
    change: (apply, key = '', now = Date.now(), label = null) => {
      const s = get();
      const sameDrag =
        key !== '' && key === s.lastKey && now - s.lastAt < COALESCE_MS;
      if (!sameDrag) {
        set({
          past: keep(s.past, snapshotEdit(edit.getState())),
          pastLabels: keep(s.pastLabels, label),
          future: [],
          futureLabels: [],
        });
      }
      set({ lastKey: key, lastAt: now });
      apply();
    },
    undo: () => {
      const { past, future, pastLabels, futureLabels } = get();
      const last = past[past.length - 1];
      if (!last) return false;
      set({
        past: past.slice(0, -1),
        pastLabels: pastLabels.slice(0, -1),
        future: keep(future, snapshotEdit(edit.getState())),
        futureLabels: keep(
          futureLabels,
          pastLabels[pastLabels.length - 1] ?? null,
        ),
        lastKey: '',
        lastAt: 0,
      });
      edit.getState().restoreEdit(last);
      return true;
    },
    redo: () => {
      const { past, future, pastLabels, futureLabels } = get();
      const next = future[future.length - 1];
      if (!next) return false;
      set({
        future: future.slice(0, -1),
        futureLabels: futureLabels.slice(0, -1),
        past: keep(past, snapshotEdit(edit.getState())),
        pastLabels: keep(
          pastLabels,
          futureLabels[futureLabels.length - 1] ?? null,
        ),
        lastKey: '',
        lastAt: 0,
      });
      edit.getState().restoreEdit(next);
      return true;
    },
    setPast: past => set({ past, pastLabels: past.map(() => null) }),
    clear: () =>
      set({
        past: [],
        future: [],
        pastLabels: [],
        futureLabels: [],
        lastKey: '',
        lastAt: 0,
      }),
  }));
}

/** What Undo would take back now (null: nothing, or not said). */
export const nextUndo = (s: HistoryState): HistoryLabel | null =>
  s.pastLabels[s.pastLabels.length - 1] ?? null;

/** What Redo would put back now. */
export const nextRedo = (s: HistoryState): HistoryLabel | null =>
  s.futureLabels[s.futureLabels.length - 1] ?? null;

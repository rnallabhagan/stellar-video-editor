import { createStore, type StoreApi } from 'zustand/vanilla';

import type { SettingsRepository } from '../ports/storage';

/**
 * Editing mode (owner, 2026-12-02; CLAUDE.md §1 "Feature modes"). The one
 * place that decides which features with patent doubt are on
 * (docs/release/patent-screen.md §5). Everything else reads this module.
 * - `standard` (default): highlights from motion, sound and sharpness only;
 *   the first auto edit cuts freely; Fill crops centre on motion, else the
 *   middle; add-on tools hidden.
 * - `advanced`: faces and smiles too, the first auto edit snaps to the
 *   beat, and the add-on's tools in editions that have it.
 */
export type EditingMode = 'standard' | 'advanced';

export const EDITING_MODE_KEY = 'editingMode';
export const DEFAULT_EDITING_MODE: EditingMode = 'standard';

export type Features = {
  /**
   * Face detection runs (with smile classification), and faces and smiles
   * count in highlight scoring and centre Fill crops. Off = analysis skips
   * the face model and face data is dropped from cached signals.
   */
  faces: boolean;
  /** The first auto edit snaps its cuts to the beat ("Cut on the beat" on). */
  autoBeatSnap: boolean;
  /** The add-on's tools appear (only in editions that bundle it). */
  addOn: boolean;
};

/** What [mode] turns on; [hasAddOn] = this build bundles the add-on. */
export function featuresFor(mode: EditingMode, hasAddOn: boolean): Features {
  const on = mode === 'advanced';
  return { faces: on, autoBeatSnap: on, addOn: on && hasAddOn };
}

export const isEditingMode = (v: string | null): v is EditingMode =>
  v === 'standard' || v === 'advanced';

/** The default mode's features (for stores made without a mode store). */
export const defaultFeatures = (): Features =>
  featuresFor(DEFAULT_EDITING_MODE, false);

export type EditingModeState = {
  mode: EditingMode;
  setMode: (mode: EditingMode) => void;
  /** Reads the saved mode (once, at app start). */
  load: () => Promise<void>;
};

export type EditingModeStoreApi = StoreApi<EditingModeState>;

/** The editing mode, saved under `editingMode` in the app's settings. */
export function createEditingModeStore(
  settings: SettingsRepository,
): EditingModeStoreApi {
  return createStore<EditingModeState>()(set => ({
    mode: DEFAULT_EDITING_MODE,
    setMode: mode => {
      set({ mode });
      settings.set(EDITING_MODE_KEY, mode).catch(() => null);
    },
    load: async () => {
      const saved = await settings.get(EDITING_MODE_KEY).catch(() => null);
      if (isEditingMode(saved)) set({ mode: saved });
    },
  }));
}

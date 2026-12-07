import { createStore, type StoreApi } from 'zustand/vanilla';

import type { ExportFps, ExportHeight } from '../utils/exportSize';

/** Frame rate choice: the clips' own (30 or 60), or a fixed one. */
export type FpsChoice = 'clips' | ExportFps;

export type ExportPrefs = {
  height: ExportHeight;
  fps: FpsChoice;
  setHeight: (height: ExportHeight) => void;
  setFps: (fps: FpsChoice) => void;
};

/**
 * Quality and frame rate for saving (owner's Edit video design,
 * 2026-11-25): chosen in Video settings, used by Export. For this run of
 * the app only.
 */
export function createExportPrefsStore(): StoreApi<ExportPrefs> {
  return createStore<ExportPrefs>()(set => ({
    height: 1080,
    fps: 'clips',
    setHeight: height => set({ height }),
    setFps: fps => set({ fps }),
  }));
}

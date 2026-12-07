import type { Preset } from '../types/engine';
import type { PresetId } from '../types/timeline';

/** Style presets (CLAUDE.md §9.4). Weights sum to 1. */
export const PRESETS: Readonly<Record<PresetId, Preset>> = {
  action: {
    weights: { audio: 0.35, motion: 0.35, faces: 0.1, quality: 0.2 },
    avgClipSec: 2.5,
  },
  people: {
    weights: { audio: 0.2, motion: 0.1, faces: 0.5, quality: 0.2 },
    avgClipSec: 3.0,
  },
  scenic: {
    weights: { audio: 0.1, motion: 0.1, faces: 0.1, quality: 0.7 },
    avgClipSec: 4.0,
  },
};

export const DEFAULT_PRESET: PresetId = 'action';

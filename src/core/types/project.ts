import type { PresetId, Timeline } from './timeline';

/** A saved edit (§7). Shown in Recent edits; reopened in Preview. */
export type Project = {
  id: string;
  /** Default: "Nov 12 edit" (date only, no place). */
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Every video the user picked, in pick order (not only the used ones). */
  sourceUris: string[];
  preset: PresetId;
  timeline: Timeline;
  /** file:// JPEG in the app cache, made from the first clip. */
  thumbnailUri?: string;
  /** When it was last saved as a video; absent = still a draft. */
  exportedAt?: number;
};

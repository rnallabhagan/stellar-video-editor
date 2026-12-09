import type { MakingState } from 'stellar-core/services/making';

/**
 * Where a picked clip is while the edit is made: read, being read,
 * waiting, or left out because it couldn't be read.
 */
export type ClipState = 'done' | 'now' | 'pending' | 'skipped';

/** One state per picked clip, in pick order (the timeline's loading tiles). */
export function clipStates(
  making: Pick<MakingState, 'uris' | 'read' | 'reading' | 'skippedAt'>,
): ClipState[] {
  return making.uris.map((_, i) =>
    making.read[i]
      ? 'done'
      : making.skippedAt[i]
      ? 'skipped'
      : making.reading[i] !== undefined
      ? 'now'
      : 'pending',
  );
}

/** "Beach run.mp4" → "Beach run". */
export function clipTitle(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

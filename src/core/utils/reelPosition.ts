import { editSecOf } from '../engine/edit';
import type { RampPoint } from '../types/timeline';
/**
 * Converting between a position in the whole edit (what the live player
 * reports and seeks to) and a playhead on the timeline (clip index +
 * seconds into that clip, what the Studio timeline draws).
 */

type Span = {
  inSec: number;
  outSec: number;
  speed?: number;
  speedRamp?: readonly RampPoint[];
};
/** [sec] is edit seconds into clip [index] (a 2× clip plays its footage twice as fast). */
export type Playhead = { index: number; sec: number };

const lengthOf = (c: Span): number => editSecOf(c);

/** Seconds into the edit → clip + offset. Past the end = end of last clip. */
export function playheadAt(clips: readonly Span[], editSec: number): Playhead {
  if (clips.length === 0) return { index: 0, sec: 0 };
  let start = 0;
  const t = Math.max(0, editSec);
  for (let i = 0; i < clips.length; i++) {
    const len = lengthOf(clips[i]);
    if (t < start + len || i === clips.length - 1) {
      return { index: i, sec: Math.min(len, t - start) };
    }
    start += len;
  }
  return { index: 0, sec: 0 }; // unreachable
}

/** Clip + offset → seconds into the edit. */
export function editSecAt(clips: readonly Span[], head: Playhead): number {
  const i = Math.max(0, Math.min(head.index, clips.length - 1));
  const before = clips.slice(0, i).reduce((s, c) => s + lengthOf(c), 0);
  const len = clips[i] ? lengthOf(clips[i]) : 0;
  return before + Math.max(0, Math.min(head.sec, len));
}

/** Where clip [index] starts and ends in the edit, seconds. */
export function clipRangeInEdit(
  clips: readonly Span[],
  index: number,
): { startSec: number; endSec: number } {
  const startSec = editSecAt(clips, { index, sec: 0 });
  const len = clips[index] ? lengthOf(clips[index]) : 0;
  return { startSec, endSec: startSec + len };
}

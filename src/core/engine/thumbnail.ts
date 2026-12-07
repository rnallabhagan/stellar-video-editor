import type { TextOverlay, Timeline, TimelineClip } from '../types/timeline';
import { speedOf } from './edit';

/**
 * Video thumbnail (frame grab, Phase 14): a short timeline around one
 * moment of the edit with an optional title, which the exporter draws and
 * native reads back as a still. Pure.
 */

export const THUMBNAIL_SIZE = { width: 1280, height: 720 } as const;
/** The still is taken this far into its short timeline (text animations done). */
const LEAD_SEC = 1.5;
const TAIL_SEC = 0.5;

export type StillPlan = { timeline: Timeline; atSec: number };

/**
 * The timeline for a still of clip [index] at [sec] (edit seconds into
 * that clip), 16:9, no music, with [title] in style [styleId] if given.
 */
export function stillTimeline(
  timeline: Timeline,
  index: number,
  sec: number,
  title: string,
  styleId: string,
): StillPlan | null {
  const clip = timeline.clips[index];
  if (!clip) return null;
  const speed = speedOf(clip);
  const at = clip.inSec + Math.max(0, sec) * speed;
  const source = clip.sourceDurationSec ?? clip.outSec;
  const inSec = Math.max(0, at - LEAD_SEC * speed);
  const outSec = Math.min(source, at + TAIL_SEC * speed);
  if (outSec - inSec < 0.2) return null;
  const still: TimelineClip = { ...clip, id: 'still', inSec, outSec };
  delete still.transitionOut;
  const lengthSec = (outSec - inSec) / speed;
  const words = title.trim();
  const overlays: TextOverlay[] = words
    ? [
        {
          id: 'title',
          kind: 'text',
          text: words,
          startSec: 0,
          endSec: lengthSec,
          x: 0.5,
          y: 0.75,
          styleId,
          size: 1.6,
        },
      ]
    : [];
  return {
    timeline: {
      ...timeline,
      clips: [still],
      music: { ...timeline.music, off: true },
      fadeOutSec: 0,
      aspect: '16:9',
      overlays,
      markers: [],
    },
    atSec: Math.min(lengthSec - 0.05, (at - inSec) / speed),
  };
}

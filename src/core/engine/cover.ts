import type { Timeline, TimelineClip } from '../types/timeline';
import { editSecOf, speedOf } from './edit';

/**
 * Cover (Share, owner's design 2026-11-24): apps show a video's first frame
 * as its thumbnail, so the frame the user picks is put at the very start of
 * the saved video for a moment. Pure helpers.
 */

/** How long the cover frame shows at the start, seconds. */
export const COVER_SEC = 0.1;
/** A cover this close to the start is the first frame already. */
const AT_START_SEC = 0.05;
/** Stay a frame inside a clip's end. */
const FRAME_SEC = 1 / 30;

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/**
 * The clip on screen at edit second [sec] and the source second it shows
 * (a held Freeze frame shows its first frame). Null for an empty edit.
 */
export function frameAt(
  clips: readonly TimelineClip[],
  sec: number,
): { index: number; sourceSec: number } | null {
  if (clips.length === 0) return null;
  let start = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const length = editSecOf(c);
    if (sec < start + length || i === clips.length - 1) {
      let into = Math.max(0, Math.min(length, sec - start));
      // Inside a freeze: its first frame; after it: the freeze's length is not footage.
      for (const e of c.effects ?? []) {
        if (e.type !== 'freeze' || e.startSec === undefined) continue;
        const end = e.startSec + (e.durationSec ?? 0);
        if (into >= end) into -= e.durationSec ?? 0;
        else if (into > e.startSec) into = e.startSec;
      }
      const sourceSec = Math.min(
        c.inSec + into * speedOf(c),
        Math.max(c.inSec, c.outSec - FRAME_SEC),
      );
      return { index: i, sourceSec: round3(sourceSec) };
    }
    start += length;
  }
  return null;
}

/** True when the timeline's cover changes the saved video. */
export function coverChangesVideo(timeline: Timeline): boolean {
  return (
    !!timeline.cover?.atStart &&
    timeline.cover.sec > AT_START_SEC &&
    timeline.clips.length > 0
  );
}

/**
 * The timeline to save with its cover: a COVER_SEC clip of the cover frame
 * (same look and framing, silent, no effects) goes first; text, the music
 * envelope and the music itself move along so everything stays where it
 * was against the beat. Unchanged when the cover is the first frame.
 */
export function withCover(timeline: Timeline): Timeline {
  if (!coverChangesVideo(timeline) || !timeline.cover) return timeline;
  const at = frameAt(timeline.clips, timeline.cover.sec);
  if (!at) return timeline;
  const source = timeline.clips[at.index];
  const cover: TimelineClip = {
    ...source,
    id: `${source.id}-cover`,
    inSec: at.sourceSec,
    outSec: round3(at.sourceSec + COVER_SEC),
    volume: 0,
  };
  delete cover.transitionOut;
  delete cover.speed;
  delete cover.speedRamp;
  delete cover.speedSteps;
  delete cover.effects;
  delete cover.beatCount;
  const shift = (x: number): number => round3(x + COVER_SEC);
  return {
    ...timeline,
    clips: [cover, ...timeline.clips],
    overlays: timeline.overlays.map(o => ({
      ...o,
      startSec: shift(o.startSec),
      endSec: shift(o.endSec),
    })),
    music: {
      ...timeline.music,
      // Music that starts COVER_SEC earlier keeps its beats on the cuts.
      startSec: round3(Math.max(0, timeline.music.startSec - COVER_SEC)),
      ...(timeline.music.envelope
        ? {
            envelope: timeline.music.envelope.map(p => ({
              ...p,
              sec: shift(p.sec),
            })),
          }
        : {}),
    },
  };
}

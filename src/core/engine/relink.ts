import type { TimelineClip } from '../types/timeline';

/**
 * Relink (§11): a source video was moved or deleted and the user picked it
 * again (or a stand-in). Every clip cut from [from] now reads [to]. Clips
 * keep their in-point and length where the new video allows; one that would
 * run past its end slides back, and only a video shorter than the clip
 * makes the clip shorter.
 */
export function relinkClips(
  clips: readonly TimelineClip[],
  from: string,
  to: string,
  durationSec: number,
): TimelineClip[] {
  return clips.map(clip => {
    if (clip.uri !== from) return clip;
    const length = clip.outSec - clip.inSec;
    const inSec = Math.max(0, Math.min(clip.inSec, durationSec - length));
    const outSec = Math.min(durationSec, inSec + length);
    return {
      ...clip,
      // A new id, so per-clip caches (thumbnails) don't show the lost file.
      id: `${clip.id}~r`,
      uri: to,
      inSec,
      outSec,
      sourceDurationSec: durationSec,
    };
  });
}

/** Source videos the edit can't reach any more, in source order. */
export function missingSources(
  sourceUris: readonly string[],
  reachable: readonly boolean[],
): string[] {
  return sourceUris.filter((_, i) => reachable[i] === false);
}

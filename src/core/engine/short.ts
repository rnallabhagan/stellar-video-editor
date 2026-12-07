import type { ClipSignals } from '../types/signals';
import type { TimelineClip } from '../types/timeline';

/**
 * A Short from a long edit (Phase 16 / 17 for YouTube): the highlight
 * engine runs again, but only on the footage the long edit kept, so cut
 * pauses and trimmed-off parts never come back. Pure.
 */

type Range = { inSec: number; outSec: number };

/** Source ranges of [uri] the edit uses, sorted and merged. */
export function keptRanges(
  clips: readonly TimelineClip[],
  uri: string,
): Range[] {
  const ranges = clips
    .filter(c => c.uri === uri)
    .map(c => ({ inSec: c.inSec, outSec: c.outSec }))
    .sort((a, b) => a.inSec - b.inSec);
  const merged: Range[] = [];
  ranges.forEach(r => {
    const last = merged[merged.length - 1];
    if (last && r.inSec <= last.outSec + 1e-6) {
      last.outSec = Math.max(last.outSec, r.outSec);
    } else merged.push({ ...r });
  });
  return merged;
}

const inside = (t: number, ranges: readonly Range[]): boolean =>
  ranges.some(r => t >= r.inSec && t < r.outSec);

/**
 * [s] with everything outside [ranges] made worthless to the scorer
 * (silent, still, dark, blurred, no faces), so no highlight is picked
 * there. Times stay those of the source video.
 */
export function maskSignals(
  s: ClipSignals,
  ranges: readonly Range[],
): ClipSignals {
  const keepF = s.frameTimes.map(t => inside(t, ranges));
  const keepFace = s.faceTimes.map(t => inside(t, ranges));
  const keepA = s.audioTimes.map(t => inside(t, ranges));
  const pick = <T>(arr: T[] | undefined, keep: boolean[], off: T): T[] =>
    (arr ?? []).map((v, i) => (keep[i] ? v : off));
  return {
    ...s,
    motion: pick(s.motion, keepF, 0),
    blur: pick(s.blur, keepF, 0),
    brightness: pick(s.brightness, keepF, 0),
    clipped: pick(s.clipped, keepF, 1),
    faceCount: pick(s.faceCount, keepFace, 0),
    faceArea: pick(s.faceArea, keepFace, 0),
    smile: pick(s.smile, keepFace, -1),
    rms: pick(s.rms, keepA, 0),
    peak: pick(s.peak, keepA, 0),
  };
}

/** The sources a long edit uses, each masked to what the edit kept. */
export function shortSignals(
  clips: readonly TimelineClip[],
  signals: readonly ClipSignals[],
): ClipSignals[] {
  return signals
    .filter(s => clips.some(c => c.uri === s.uri))
    .map(s => maskSignals(s, keptRanges(clips, s.uri)));
}

/**
 * Highlights slid (same length, so cuts stay on beats) to lie inside the
 * footage the long edit kept: the beat engine places a moment around its
 * peak and can reach a little past a kept range's edge.
 */
export function slideIntoKept(
  picked: readonly TimelineClip[],
  longClips: readonly TimelineClip[],
): TimelineClip[] {
  return picked.map(c => {
    const ranges = keptRanges(longClips, c.uri);
    const len = c.outSec - c.inSec;
    const mid = (c.inSec + c.outSec) / 2;
    const r =
      ranges.find(x => mid >= x.inSec && mid < x.outSec) ??
      ranges.find(x => x.outSec - x.inSec >= len);
    if (!r || r.outSec - r.inSec < len - 1e-6) return c;
    const inSec = Math.min(Math.max(c.inSec, r.inSec), r.outSec - len);
    const round = (x: number): number => Math.round(x * 1000) / 1000;
    return { ...c, inSec: round(inSec), outSec: round(inSec + len) };
  });
}

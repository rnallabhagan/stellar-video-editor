import type { EnvelopePoint, Timeline } from 'stellar-core/types/timeline';
import { dbToLinear, type EditPlan } from './plan';

/*
 * What the edit sounds like (the phone's audio mix: Swift
 * CompositionBuilder `gainParams` / `envelopeParams`, Android
 * CompositionBuilder): the music from its start point at `gainDb` (ducked
 * by its envelope), each clip's own sound at `originalGainDb` under the
 * music (full level with no music) times the clip's volume, everything
 * ramping to silence over the end fade.
 */

/** A gain over edit time: linear between points, held before / after them. */
export type GainPoint = { sec: number; gain: number };

/**
 * One stretch of one file's sound: source seconds [fromSec, toSec) heard
 * from edit second [atSec], at [curve].
 */
export type AudioPiece = {
  kind: 'music' | 'clip';
  uri: string;
  fromSec: number;
  toSec: number;
  atSec: number;
  curve: GainPoint[];
};

export type AudioPlan = { pieces: AudioPiece[]; totalSec: number };

/** Swift `EnvelopePoint.at`: linear between points; the end gains beyond them; 1 with none. */
export function envelopeAt(
  points: readonly EnvelopePoint[],
  sec: number,
): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return 1;
  if (sec <= first.sec) return first.gain;
  if (sec >= last.sec) return last.gain;
  const i = points.findIndex(p => p.sec > sec);
  const a = points[i - 1];
  const b = points[i];
  const span = b.sec - a.sec;
  return span <= 0
    ? b.gain
    : a.gain + ((b.gain - a.gain) * (sec - a.sec)) / span;
}

/** A curve's gain at edit second [sec]. */
export function gainAt(curve: readonly GainPoint[], sec: number): number {
  return envelopeAt(curve, sec);
}

export function audioPlan(timeline: Timeline, plan: EditPlan): AudioPlan {
  const totalSec = plan.totalUs / 1e6;
  const fadeStart = plan.fadeStartUs / 1e6;
  const fading = plan.fadeUs > 0;
  const pieces: AudioPiece[] = [];
  const music = timeline.music && !timeline.music.off ? timeline.music : null;

  if (music && totalSec > 0) {
    const gain = dbToLinear(music.gainDb);
    const points = (music.envelope ?? []).filter(p => p.sec >= 0);
    const end = fading ? fadeStart : totalSec;
    const v = (sec: number): number => gain * envelopeAt(points, sec);
    const curve: GainPoint[] = [{ sec: 0, gain: v(0) }];
    for (const p of points) {
      if (p.sec > 0 && p.sec < end) curve.push({ sec: p.sec, gain: v(p.sec) });
    }
    if (fading) {
      curve.push({ sec: fadeStart, gain: v(fadeStart) });
      curve.push({ sec: totalSec, gain: 0 });
    }
    pieces.push({
      kind: 'music',
      uri: music.uri,
      fromSec: music.startSec,
      toSec: music.startSec + totalSec,
      atSec: 0,
      curve,
    });
  }

  if (timeline.keepOriginalAudio) {
    const gain = music ? dbToLinear(timeline.originalGainDb) : 1;
    const volumeOf = (i: number): number => timeline.clips[i]?.volume ?? 1;
    // Levels step in at each segment's start, but not inside the fade: it
    // ramps down from the level playing when it began (Swift `gainParams`).
    const fadeSeg = fading
      ? plan.top.find(
          s =>
            s.atMs * 1000 <= plan.fadeStartUs &&
            plan.fadeStartUs < (s.atMs + s.editMs) * 1000,
        )
      : undefined;
    const fadeLevel = gain * (fadeSeg ? volumeOf(fadeSeg.clipIndex) : 1);
    for (const seg of plan.top) {
      // Holds are silent; sped clips' sound needs a pitch-kept stretch
      // (the speed step), so they're silent until then.
      if (seg.hold || plan.timings[seg.clipIndex].sped) continue;
      const clip = timeline.clips[seg.clipIndex];
      const at = seg.atMs / 1000;
      const end = (seg.atMs + seg.editMs) / 1000;
      const level =
        fading && at >= fadeStart ? fadeLevel : gain * volumeOf(seg.clipIndex);
      const curve: GainPoint[] = [{ sec: at, gain: level }];
      if (fading && fadeStart < end) {
        const fadeAt = (sec: number): number =>
          fadeLevel * (1 - (sec - fadeStart) / (totalSec - fadeStart));
        if (fadeStart > at) curve.push({ sec: fadeStart, gain: level });
        else curve[0] = { sec: at, gain: fadeAt(at) };
        curve.push({ sec: end, gain: fadeAt(end) });
      }
      if (curve.every(p => p.gain <= 0)) continue; // muted
      pieces.push({
        kind: 'clip',
        uri: clip.uri,
        fromSec: seg.startMs / 1000,
        toSec: seg.endMs / 1000,
        atSec: at,
        curve,
      });
    }
  }
  return { pieces, totalSec };
}

import type { ClipEffect, EffectType, TimelineClip } from '../types/timeline';

/**
 * Effects (owner's Effects design, 2026-11-24): short effects the user puts
 * on a clip at the playhead, a whole number of beats long. Pure helpers;
 * `relayout` (engine/edit) times them on the clip's beats and native draws
 * them on edit time. Placed by the user only: automatic effects on the
 * beat carry patent risk, so they would be the add-on's.
 */

/** In the screen's order, with the strength a new one starts at. */
export const EFFECTS: readonly { type: EffectType; strength: number }[] = [
  { type: 'zoomPunch', strength: 0.6 },
  { type: 'grain', strength: 0.5 },
  { type: 'lightLeak', strength: 0.6 },
  { type: 'glow', strength: 0.4 },
  { type: 'rgbSplit', strength: 0.5 },
  { type: 'freeze', strength: 1 },
];

/** Freeze frame holds 1–4 beats (its slider is beats, not strength). */
export const FREEZE_BEATS = [1, 2, 3, 4] as const;

const round2 = (x: number): number => Math.round(x * 100) / 100;

/**
 * The effects of a clip [beats] long, kept inside it (moved back or
 * shortened when the clip got shorter), each timed by [secOf](fromBeat,
 * count) — edit seconds from the clip's start.
 */
export function layEffects(
  effects: readonly ClipEffect[],
  beats: number,
  secOf: (fromBeat: number, count: number) => number,
): ClipEffect[] {
  return effects.flatMap(e => {
    // A freeze leaves at least one beat of the clip playing.
    const room = e.type === 'freeze' ? beats - 1 : beats;
    if (room < 1) return [];
    const n = Math.max(1, Math.min(e.beats, room));
    const start = Math.max(0, Math.min(e.startBeat, beats - n));
    return [
      {
        ...e,
        startBeat: start,
        beats: n,
        startSec: secOf(0, start),
        durationSec: secOf(start, n),
      },
    ];
  });
}

/** The clip's effect of [type], if it has one. */
export function effectOf(
  clip: TimelineClip | undefined,
  type: EffectType,
): ClipEffect | undefined {
  return clip?.effects?.find(e => e.type === type);
}

function withEffects(clip: TimelineClip, effects: ClipEffect[]): TimelineClip {
  const next: TimelineClip = { ...clip, effects };
  if (effects.length === 0) delete next.effects;
  return next;
}

/**
 * Turns [type] on (at [atBeat] of the clip, [beats] grid steps long: one
 * beat, or `newEffectBeats` with Cut on the beat off) or off for clip
 * [index]. The caller re-lays the clips (relayout) to time it.
 */
export function toggleEffect(
  clips: readonly TimelineClip[],
  index: number,
  type: EffectType,
  atBeat: number,
  beats = 1,
): TimelineClip[] {
  return clips.map((c, i) => {
    if (i !== index) return c;
    const list = c.effects ?? [];
    if (list.some(e => e.type === type)) {
      return withEffects(
        c,
        list.filter(e => e.type !== type),
      );
    }
    const strength = EFFECTS.find(e => e.type === type)?.strength ?? 0.5;
    return withEffects(c, [
      ...list,
      {
        type,
        startBeat: Math.max(0, Math.floor(atBeat)),
        beats: Math.max(1, Math.round(beats)),
        strength,
      },
    ]);
  });
}

/** Changes one effect of clip [index]: strength (0–1), beats or start. */
export function updateEffect(
  clips: readonly TimelineClip[],
  index: number,
  type: EffectType,
  change: Partial<Pick<ClipEffect, 'strength' | 'beats' | 'startBeat'>>,
): TimelineClip[] {
  return clips.map((c, i) =>
    i !== index
      ? c
      : withEffects(
          c,
          (c.effects ?? []).map(e =>
            e.type !== type
              ? e
              : {
                  ...e,
                  ...change,
                  strength: round2(
                    Math.min(1, Math.max(0, change.strength ?? e.strength)),
                  ),
                },
          ),
        ),
  );
}

/**
 * Edit seconds a clip holds a Freeze frame (the others add none). Sped
 * clips don't freeze (their footage isn't 1:1 with the edit).
 */
export function freezeSecOf(clip: {
  effects?: readonly ClipEffect[];
  speed?: number;
  speedRamp?: readonly unknown[];
}): number {
  if ((clip.speed ?? 1) !== 1 || (clip.speedRamp?.length ?? 0) > 1) return 0;
  return (clip.effects ?? [])
    .filter(e => e.type === 'freeze')
    .reduce((s, e) => s + (e.durationSec ?? 0), 0);
}

/**
 * "Use on every clip": clip [from]'s effect [type] on every other clip
 * that hasn't got one, at the same beat into the clip, as long and as
 * strong (relayout keeps it inside shorter clips). Sped clips get no
 * freeze. The caller re-lays the clips. Unchanged when [from] hasn't it.
 */
export function applyEffectToAll(
  clips: readonly TimelineClip[],
  from: number,
  type: EffectType,
): TimelineClip[] {
  const source = effectOf(clips[from], type);
  if (!source) return [...clips];
  const copy: ClipEffect = {
    type,
    startBeat: source.startBeat,
    beats: source.beats,
    strength: source.strength,
  };
  return clips.map(c => {
    if (effectOf(c, type)) return c;
    const sped = (c.speed ?? 1) !== 1 || (c.speedRamp?.length ?? 0) > 1;
    if (type === 'freeze' && sped) return c;
    return withEffects(c, [...(c.effects ?? []), { ...copy }]);
  });
}

/** "Remove from every clip": effect [type] off every clip. */
export function removeEffectFromAll(
  clips: readonly TimelineClip[],
  type: EffectType,
): TimelineClip[] {
  return clips.map(c =>
    effectOf(c, type)
      ? withEffects(
          c,
          (c.effects ?? []).filter(e => e.type !== type),
        )
      : c,
  );
}

/** How many clips have effect [type]. */
export function clipsWithEffect(
  clips: readonly TimelineClip[],
  type: EffectType,
): number {
  return clips.filter(c => effectOf(c, type)).length;
}

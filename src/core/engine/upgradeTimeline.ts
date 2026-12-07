import {
  TIMELINE_DEFAULTS,
  TIMELINE_VERSION,
  type ClipEffect,
  type EffectType,
  type Timeline,
  type TimelineClip,
} from '../types/timeline';
import { editSecOf, newEffectBeats, relayout, stepsPerBeat } from './edit';
import { FREE_GRID } from './longEdit';

/**
 * Brings a saved timeline (any version we ever wrote) up to the current
 * one. Pure: called when a project is read from SQLite, so old projects
 * open unchanged; the next save writes the new version.
 *
 * v1 → v2: adds music/original gains, aspect, themeId and overlays with the
 * defaults that sound and look exactly like v1 rendered. Clip fields are
 * all optional in v2, so v1 clips are already valid.
 */
export function upgradeTimeline(saved: unknown): Timeline {
  if (!isObject(saved)) throw new Error('Saved timeline is not an object');
  const version = saved.version;

  if (version === TIMELINE_VERSION) {
    return withSecondLengths(withTeamEffects(saved as unknown as Timeline));
  }

  if (version === 1) {
    const music = isObject(saved.music) ? saved.music : {};
    return {
      ...(saved as Record<string, unknown>),
      version: TIMELINE_VERSION,
      music: { ...music, gainDb: TIMELINE_DEFAULTS.musicGainDb },
      originalGainDb: TIMELINE_DEFAULTS.originalGainDb,
      aspect: TIMELINE_DEFAULTS.aspect,
      themeId: null,
      overlays: [],
    } as unknown as Timeline;
  }

  throw new Error(`Unknown timeline version ${String(version)}`);
}

/**
 * Edits made with Cut on the beat off before 2026-12-02 (mobile R1) got
 * effects and transitions one 0.1 s step per "beat": an effect of 1 step,
 * a transition of ½–4 steps. Those become seconds lengths (effect 1 s,
 * freeze 1.5 s, transition stops × 0.5 s); longer ones were set by the
 * user and stay. Highlight reels only (long videos always had the grid).
 */
function withSecondLengths(timeline: Timeline): Timeline {
  if (timeline.snapToBeat !== false || timeline.mode === 'long') {
    return timeline;
  }
  const per = stepsPerBeat(FREE_GRID);
  const shortTransition = (beats: number): boolean => beats > 0 && beats <= 4;
  if (
    !timeline.clips.some(
      c =>
        c.effects?.some(e => e.beats === 1) ||
        shortTransition(c.transitionOut?.beats ?? 0),
    )
  ) {
    return timeline;
  }
  const clips = timeline.clips.map(c => {
    const next: TimelineClip = { ...c };
    if (c.effects?.some(e => e.beats === 1)) {
      next.effects = c.effects.map(e =>
        e.beats === 1 ? { ...e, beats: newEffectBeats(e.type, FREE_GRID) } : e,
      );
    }
    const t = c.transitionOut;
    if (t && shortTransition(t.beats)) {
      next.transitionOut = { ...t, beats: t.beats * per };
    }
    return next;
  });
  return { ...timeline, clips: relayout(clips, FREE_GRID) };
}

/** Effect names written by the 2026-12-01 inline Effects panel. */
const OLD_EFFECT_NAMES: Record<string, EffectType> = {
  zoom: 'zoomPunch',
  leak: 'lightLeak',
  rgb: 'rgbSplit',
};

/**
 * Edits saved by the 2026-12-01 build (inline Effects panel) stored effects
 * as `{type: 'zoom'|'leak'|'rgb'|…, startSec, beats?, durationSec}`; the
 * Effects screen's shape is `{type: 'zoomPunch'|…, startBeat, beats}`. Old
 * ones are moved onto the clip's beats (relayout re-times them); current
 * ones pass through untouched.
 */
function withTeamEffects(timeline: Timeline): Timeline {
  if (!timeline.clips.some(c => c.effects?.some(isOldEffect))) return timeline;
  return {
    ...timeline,
    clips: timeline.clips.map(c =>
      c.effects?.some(isOldEffect) ? upgradeEffects(c) : c,
    ),
  };
}

function isOldEffect(e: ClipEffect): boolean {
  return typeof e.startBeat !== 'number' || e.type in OLD_EFFECT_NAMES;
}

function upgradeEffects(clip: TimelineClip): TimelineClip {
  const beats = Math.max(1, clip.beatCount ?? 1);
  const beatSec = editSecOf(clip) / beats;
  const seen = new Set<EffectType>();
  const effects: ClipEffect[] = [];
  for (const e of clip.effects ?? []) {
    if (!isOldEffect(e)) {
      effects.push(e);
      seen.add(e.type);
      continue;
    }
    const type = OLD_EFFECT_NAMES[e.type] ?? e.type;
    if (seen.has(type)) continue;
    seen.add(type);
    const startBeat = Math.min(
      beats - 1,
      Math.max(0, Math.round((e.startSec ?? 0) / beatSec)),
    );
    const length =
      typeof e.beats === 'number' && e.beats > 0
        ? e.beats
        : Math.round((e.durationSec ?? beatSec) / beatSec);
    effects.push({
      type,
      startBeat,
      beats: Math.max(1, Math.min(beats - startBeat, length)),
      strength: e.strength,
      startSec: e.startSec,
      durationSec: e.durationSec,
    });
  }
  return { ...clip, effects };
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

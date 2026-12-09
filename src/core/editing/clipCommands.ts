import { getTrack } from '../catalog/music/tracks';
import {
  editSecOf,
  moveClip,
  removeClip,
  setMatchCut,
  setTransitionOut,
} from '../engine/edit';
import {
  duplicateClip,
  MAX_CLIP_VOLUME,
  setClipSpeed,
  setFrameZoom,
  setClipVolume,
  type ClipSpeed,
  splitClip,
} from '../engine/clipTools';
import { trimToPlayhead } from '../engine/longEdit';
import { gridFor, setClipRange } from '../engine/trim';
import type { EditStoreApi } from '../state/editStore';
import type { HistoryStoreApi } from '../state/historyStore';
import type {
  Aspect,
  Focus,
  TimelineClip,
  Transition,
} from '../types/timeline';

/**
 * Changes to one clip of the edit (Edit video's clip tools, timeline and
 * keys), each one Undo step. Each returns the clip to select afterwards,
 * or null when nothing changed (the screen says why).
 */
export type ClipCommands = {
  /**
   * Splits the clip playing at edit second [atSec] there (on the nearest
   * beat); the second half is the user's and keeps the transition.
   * Selects the second half.
   */
  splitAt: (atSec: number) => number | null;
  /**
   * Long videos' quick cut: removes the part of the clip playing at edit
   * second [atSec] before ('start') or after ('end') it; the rest closes
   * up. Null when the playhead is too near the clip's edge.
   */
  cutAt: (atSec: number, side: 'start' | 'end') => number | null;
  duplicate: (index: number) => number | null;
  /** Removes clip [index]; the edit always keeps one. */
  remove: (index: number) => number | null;
  /**
   * Moves clip [from] to position [to] (drag, ⌥ ← / →). Moves of the same
   * clip close together are one Undo step.
   */
  move: (from: number, to: number) => number | null;
  /**
   * Trim → Keep: clip [index] uses source seconds [span] (whole steps of
   * the edit's grid), marked as the user's.
   */
  trim: (
    index: number,
    span: { inSec: number; outSec: number },
  ) => number | null;
  /** The clip's own sound, 0–2 (1 = as filmed); a drag is one Undo step. */
  setVolume: (index: number, volume: number) => number | null;
  /**
   * Fit (whole picture, bars) or Fill (the frame, cropped) for clip
   * [index]. Fill centres on [focus] when given (a drag on the picture),
   * else keeps its focus (else the middle); Fit forgets it. Changing Fit /
   * Fill drops a zoom crop (a pan keeps it). One Undo step; null when
   * nothing changed.
   */
  setFit: (
    index: number,
    fit: 'fit' | 'fill',
    focus?: { x: number; y: number },
  ) => number | null;
  /**
   * Fit & zoom's − / +: clip [index] at [zoom] relative to Fill (clipTools
   * `setFrameZoom`; below 1 shows more, down to the whole picture), around
   * [focus] (default: its own). [src] = its upright source size. One Undo step.
   */
  setZoom: (
    index: number,
    zoom: number,
    src: { width: number; height: number },
    aspect: Aspect,
    focus?: Focus,
  ) => number | null;
  /**
   * Speed → Apply: clip [index] at one speed or on a ramp, the user's. Its
   * range changes to whole beats so the cuts stay on the beat.
   */
  setSpeed: (index: number, speed: ClipSpeed) => number | null;
  /**
   * Transition: the cut after clip [index] gets [transition]
   * (a Cut removes it). Changes of the same cut's length close together are
   * one Undo step (a slider drag).
   */
  setTransition: (index: number, transition: Transition) => number | null;
  /**
   * Match cut: clip [index + 1] starts at [inSec] of its footage (the frame
   * that best matches clip [index]'s last one), with a match cut into it.
   */
  matchCut: (index: number, inSec: number) => number | null;
};

/** Where each clip starts in the edit, seconds, and the edit's end. */
export function clipStarts(clips: readonly TimelineClip[]): number[] {
  const starts = [0];
  for (const c of clips) starts.push(starts[starts.length - 1] + editSecOf(c));
  return starts;
}

/** The clip playing at edit second [sec] (the last one at the very end). */
export function clipIndexAtSec(
  clips: readonly TimelineClip[],
  sec: number,
): number {
  const starts = clipStarts(clips);
  for (let i = 1; i < starts.length; i++) if (sec < starts[i]) return i - 1;
  return Math.max(0, clips.length - 1);
}

/**
 * Where the playhead goes when the edit changes under it: when clips were
 * only put in (every clip before is still there, unchanged, in the same
 * order), it stays on the same frame of the same clip, so a video joining
 * before it doesn't change the picture. Any other change keeps [at].
 */
export function playheadAfter(
  before: readonly TimelineClip[],
  after: readonly TimelineClip[],
  at: number,
): number {
  if (before.length === 0 || after.length <= before.length) return at;
  const places: number[] = [];
  let j = 0;
  for (const clip of before) {
    while (j < after.length && after[j].id !== clip.id) j += 1;
    if (j === after.length) return at;
    if (Math.abs(editSecOf(after[j]) - editSecOf(clip)) > 1e-6) return at;
    places.push(j);
    j += 1;
  }
  const i = clipIndexAtSec(before, at);
  const offset = at - clipStarts(before)[i];
  return clipStarts(after)[places[i]] + offset;
}

const defaultId = (): string =>
  `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function createClipCommands({
  edit,
  history,
  newId = defaultId,
}: {
  edit: EditStoreApi;
  history: HistoryStoreApi;
  /** Ids for new clips (split, duplicate); tests pass their own. */
  newId?: () => string;
}): ClipCommands {
  const clipsNow = (): TimelineClip[] => edit.getState().timeline?.clips ?? [];

  /** The edit's grid: its music's beats, or 0.1 s steps (long, Cut on the beat off). */
  const gridNow = (): number[] => {
    const s = edit.getState();
    const t = s.timeline;
    if (!t) return [];
    return gridFor(
      getTrack(t.music.trackId),
      t.music.startSec,
      s.mode === 'long' || t.snapToBeat === false,
    );
  };

  const commit = (
    next: TimelineClip[] | null,
    select: number,
    action: string,
    clip: number,
    key = '',
  ): number | null => {
    if (!next) return null;
    history
      .getState()
      .change(() => edit.getState().applyClips(next), key, Date.now(), {
        action,
        clip: clip + 1,
      });
    return Math.max(0, Math.min(select, next.length - 1));
  };

  return {
    splitAt(atSec) {
      const clips = clipsNow();
      if (clips.length === 0) return null;
      const index = clipIndexAtSec(clips, atSec);
      const into = atSec - clipStarts(clips)[index];
      return commit(
        splitClip(clips, gridNow(), index, into, newId()),
        index + 1,
        'split',
        index,
      );
    },

    cutAt(atSec, side) {
      const clips = clipsNow();
      if (clips.length === 0) return null;
      const index = clipIndexAtSec(clips, atSec);
      const into = atSec - clipStarts(clips)[index];
      return commit(
        trimToPlayhead(clips, gridNow(), index, into, side),
        index,
        side === 'start' ? 'cutBefore' : 'cutAfter',
        index,
      );
    },

    duplicate(index) {
      return commit(
        duplicateClip(clipsNow(), gridNow(), index, newId()),
        index + 1,
        'duplicate',
        index,
      );
    },

    remove(index) {
      return commit(
        removeClip(clipsNow(), gridNow(), index),
        index,
        'delete',
        index,
      );
    },

    move(from, to) {
      const clips = clipsNow();
      const target = Math.max(0, Math.min(clips.length - 1, to));
      return commit(
        moveClip(clips, gridNow(), from, target),
        target,
        'move',
        from,
        `move-${clips[from]?.id}`,
      );
    },

    trim(index, span) {
      const clips = clipsNow();
      const clip = clips[index];
      if (!clip) return null;
      const same =
        Math.abs(clip.inSec - span.inSec) < 1e-3 &&
        Math.abs(clip.outSec - span.outSec) < 1e-3;
      if (same) return null;
      return commit(
        setClipRange(clips, gridNow(), index, span),
        index,
        'trim',
        index,
      );
    },

    setFit(index, fit, focus) {
      const clips = clipsNow();
      const clip = clips[index];
      if (!clip) return null;
      const { focus: kept, crop, ...rest } = clip;
      // Only a pan (Fill staying Fill) keeps the zoom crop.
      const framed =
        fit === 'fill' && clip.fit === 'fill' && crop
          ? { ...rest, crop }
          : rest;
      const next: TimelineClip =
        fit === 'fill'
          ? { ...framed, fit, focus: focus ?? kept ?? { x: 0.5, y: 0.5 } }
          : { ...framed, fit };
      if (JSON.stringify(next) === JSON.stringify(clip)) return null;
      return commit(
        clips.map((c, i) => (i === index ? next : c)),
        index,
        'frame',
        index,
      );
    },

    setZoom(index, zoom, src, aspect, focus) {
      const clips = clipsNow();
      const clip = clips[index];
      if (!clip) return null;
      const next = setFrameZoom(clips, index, zoom, src, aspect, focus);
      if (JSON.stringify(next[index]) === JSON.stringify(clip)) return null;
      return commit(next, index, 'frame', index);
    },

    setVolume(index, volume) {
      const clips = clipsNow();
      const clip = clips[index];
      if (!clip) return null;
      const v = Math.min(MAX_CLIP_VOLUME, Math.max(0, volume));
      if (Math.abs((clip.volume ?? 1) - v) < 0.005) return null;
      return commit(
        setClipVolume(clips, index, v),
        index,
        'volume',
        index,
        `volume-${clip.id}`,
      );
    },

    setTransition(index, transition) {
      const clips = clipsNow();
      const clip = clips[index];
      if (!clip || index >= clips.length - 1) return null;
      const now = clip.transitionOut;
      const nowType = now?.type ?? 'cut';
      const sameType = nowType === transition.type;
      if (
        sameType &&
        (nowType === 'cut' ||
          ((now?.beats ?? 0) === transition.beats &&
            (now?.align ?? 'centre') === (transition.align ?? 'centre')))
      ) {
        return null;
      }
      return commit(
        setTransitionOut(clips, gridNow(), index, transition),
        index,
        'transition',
        index,
        // A length drag on one cut is one step; a new type is its own.
        sameType ? `transition-${clip.id}` : '',
      );
    },

    matchCut(index, inSec) {
      const clips = clipsNow();
      if (!clips[index + 1]) return null;
      return commit(
        setMatchCut(clips, gridNow(), index, inSec),
        index,
        'transition',
        index,
      );
    },

    setSpeed(index, speed) {
      const clips = clipsNow();
      if (!clips[index]) return null;
      return commit(
        setClipSpeed(clips, gridNow(), index, speed),
        index,
        'speed',
        index,
      );
    },
  };
}

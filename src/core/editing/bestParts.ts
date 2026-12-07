import { otherMoment } from '../engine/edit';
import {
  dropMoment,
  findSpares,
  keepSpare,
  type Spare,
} from '../engine/moments';
import { isPhotoUri } from '../engine/photos';
import { scoreClip, signalsForMode } from '../engine/score';
import type { EditingMode } from '../state/features';
import { capsPerSource, slotsFor, sourceWeight } from '../engine/select';
import type { Preset } from '../types/engine';
import type { ClipSignals } from '../types/signals';
import type { TimelineClip } from '../types/timeline';

/**
 * Best parts (phone: Moments; web design 08): every part Stellar found in
 * each video — in the edit, or found but left out ("spares") — kept,
 * dropped or swapped as a draft, without trim handles. Update edit applies
 * the draft as one Undo step. Pure; the screens keep the draft.
 */
export type PartsDraft = {
  clips: TimelineClip[];
  spares: Spare[];
  /** The selected part's id (a clip's or a spare's). */
  selected: string;
};

/** One picked video and its parts. */
export type PartSource = {
  uri: string;
  /** Pick order (0 first). */
  order: number;
  durationSec: number;
  /** Its parts in the edit, with their place in it. */
  kept: { clip: TimelineClip; index: number }[];
  spares: Spare[];
};

/** Why a part was left out. */
export type LeftOut = 'dropped' | 'share' | 'full';

type Span = { inSec: number; outSec: number };

/** The draft as the page opens: the edit's parts and the spares found. */
export function startParts(
  clips: readonly TimelineClip[],
  signals: readonly ClipSignals[],
  preset: Preset,
  grid: readonly number[],
  selected?: string,
  mode: EditingMode = 'standard',
): PartsDraft {
  return {
    clips: [...clips],
    spares: findSpares(clips, signals, preset, grid, [], undefined, mode),
    selected: selected ?? clips[0]?.id ?? '',
  };
}

/** Pick order of the videos: analysis order, then any others in the edit. */
export function videoOrder(
  signals: readonly ClipSignals[],
  clips: readonly TimelineClip[],
): string[] {
  const uris = signals.map(s => s.uri);
  for (const c of clips) if (!uris.includes(c.uri)) uris.push(c.uri);
  return uris;
}

/** The videos with parts, in pick order. */
export function sourcesOf(
  draft: PartsDraft,
  order: readonly string[],
  signals: readonly ClipSignals[],
): PartSource[] {
  return order
    .map((uri, i) => {
      const kept = draft.clips
        .map((clip, index) => ({ clip, index }))
        .filter(k => k.clip.uri === uri);
      const spares = draft.spares.filter(s => s.uri === uri);
      const durationSec =
        signals.find(s => s.uri === uri)?.durationSec ??
        kept[0]?.clip.sourceDurationSec ??
        Math.max(0, ...kept.map(k => k.clip.outSec));
      return { uri, order: i, durationSec, kept, spares };
    })
    .filter(s => s.kept.length + s.spares.length > 0);
}

/**
 * Every part's id in reading order (video by video, left to right): what
 * ↑ / ↓ walk through.
 */
export function partIds(sources: readonly PartSource[]): string[] {
  return sources.flatMap(s =>
    [
      ...s.kept.map(k => ({ id: k.clip.id, at: k.clip.inSec })),
      ...s.spares.map(p => ({ id: p.id, at: p.inSec })),
    ]
      .sort((a, b) => a.at - b.at)
      .map(p => p.id),
  );
}

/** The part [step] before (−1) or after (1) the selected one. */
export function stepPart(
  sources: readonly PartSource[],
  selected: string,
  step: 1 | -1,
): string {
  const ids = partIds(sources);
  const at = ids.indexOf(selected);
  if (at < 0) return ids[0] ?? selected;
  return ids[Math.min(ids.length - 1, Math.max(0, at + step))];
}

/** Keep: the spare goes into the edit as yours; it stays selected. */
export function keepPart(
  draft: PartsDraft,
  spareId: string,
  grid: readonly number[],
  order: readonly string[],
): PartsDraft | null {
  const spare = draft.spares.find(s => s.id === spareId);
  if (!spare) return null;
  const kept = keepSpare(draft.clips, grid, spare, order);
  return {
    clips: kept.clips,
    spares: draft.spares.filter(s => s.id !== spareId),
    selected: kept.clips[kept.index].id,
  };
}

/**
 * Drop: the part leaves the edit and stays as a dashed spare (selected).
 * 'last' when it is the edit's only part; null when it isn't in the edit.
 */
export function dropPart(
  draft: PartsDraft,
  clipId: string,
  grid: readonly number[],
): PartsDraft | 'last' | null {
  const index = draft.clips.findIndex(c => c.id === clipId);
  if (index < 0) return null;
  const dropped = dropMoment(draft.clips, grid, index);
  if (!dropped) return 'last';
  return {
    clips: dropped.clips,
    spares: [...draft.spares, dropped.spare],
    selected: dropped.spare.id,
  };
}

/**
 * Try another part: the selected box moves to the next best stretch of its
 * video, not shown before ([tried] for that video). After trying them all
 * it starts over from the best. Returns the draft and what has been tried,
 * or null when the video has no other good part.
 */
export function otherPart(
  draft: PartsDraft,
  signals: readonly ClipSignals[],
  preset: Preset,
  grid: readonly number[],
  tried: readonly Span[],
  mode: EditingMode = 'standard',
): { draft: PartsDraft; tried: Span[] } | null {
  const index = draft.clips.findIndex(c => c.id === draft.selected);
  const spare = draft.spares.find(s => s.id === draft.selected);
  const current: (Span & { uri: string }) | undefined =
    index >= 0 ? draft.clips[index] : spare;
  if (!current) return null;
  const source = signals.find(s => s.uri === current.uri);
  if (!source) return null;
  const others = draft.spares.filter(s => s.id !== spare?.id);

  const attempt = (seen: readonly Span[]): PartsDraft | null => {
    if (index >= 0) {
      const next = otherMoment(
        draft.clips,
        grid,
        index,
        source,
        preset,
        [...seen, ...others],
        mode,
      );
      if (!next) return null;
      next[index] = { ...next[index], origin: 'user' };
      return { clips: next, spares: others, selected: next[index].id };
    }
    const [moved] = findSpares(
      draft.clips,
      [source],
      preset,
      grid,
      [...seen, ...others].map(s => ({
        inSec: s.inSec,
        outSec: s.outSec,
        uri: current.uri,
      })),
      1,
      mode,
    );
    if (!moved) return null;
    return {
      clips: draft.clips,
      spares: [...others, { ...moved, dropped: spare?.dropped ?? false }],
      selected: moved.id,
    };
  };

  const shown = [...tried, { inSec: current.inSec, outSec: current.outSec }];
  const next = attempt(shown);
  if (next) return { draft: next, tried: shown };
  if (shown.length > 1) {
    // Tried them all: start over from the best one.
    const again = attempt([{ inSec: current.inSec, outSec: current.outSec }]);
    if (again) return { draft: again, tried: [] };
  }
  return null;
}

/**
 * Why [spare] was left out: you dropped it, its video already had its
 * share, or the edit was full at its length (phone: Moments).
 */
export function leftOutReason(
  spare: Spare,
  sources: readonly PartSource[],
  signals: readonly ClipSignals[],
  targetSec: number,
  preset: Preset,
  mode: EditingMode = 'standard',
): LeftOut {
  if (spare.dropped) return 'dropped';
  const keptHere = sources.find(s => s.uri === spare.uri)?.kept.length ?? 0;
  // Each video's share follows how much good footage it has (§9.5.4).
  const videos = signals.filter(s => !isPhotoUri(s.uri));
  const caps = capsPerSource(
    slotsFor(targetSec, preset),
    videos.map(s => sourceWeight(scoreClip(signalsForMode(s, mode), preset))),
  );
  const cap = caps[videos.findIndex(s => s.uri === spare.uri)] ?? 1;
  return keptHere >= cap ? 'share' : 'full';
}

/** Whether the draft changes the edit (Update edit has something to do). */
export function partsChanged(
  draft: PartsDraft,
  clips: readonly TimelineClip[],
): boolean {
  return JSON.stringify(draft.clips) !== JSON.stringify(clips);
}

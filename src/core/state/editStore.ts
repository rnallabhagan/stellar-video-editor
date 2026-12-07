import { createStore, type StoreApi } from 'zustand/vanilla';

import { buildTimeline } from '../engine/buildTimeline';
import { editLengthSec, musicStartOf } from '../engine/edit';
import { DEFAULT_PRESET } from '../engine/presets';
import { buildLongTimeline } from '../engine/longEdit';
import { shortSignals, slideIntoKept } from '../engine/short';
import { fitOverlays } from '../engine/text';
import { DEFAULT_TRACK_ID, getTrack } from '../catalog/music/tracks';
import type { Project } from '../types/project';
import { beatsAreSure } from '../types/music';
import {
  aspectForClips,
  CENTRE,
  clipsForAspect,
  smartFocus,
} from '../engine/frame';
import { defaultFeatures, type Features } from './features';
import { relinkClips } from '../engine/relink';
import type { ClipSignals } from '../types/signals';
import type {
  Aspect,
  ChapterMarker,
  ClipOrder,
  EditMode,
  Focus,
  PresetId,
  TargetDurationSec,
  TextOverlay,
  Timeline,
  TimelineClip,
} from '../types/timeline';

export const DEFAULT_TARGET_SEC: TargetDurationSec = 30;

/** The edit being worked on: picked videos → analysis → timeline. */
export type EditState = {
  /** Set once the edit is saved as a project. */
  projectId: string | null;
  createdAt: number | null;
  sourceUris: string[];
  /** Signals of the analyzed videos (cached in SQLite). */
  signals: ClipSignals[];
  preset: PresetId;
  targetDurationSec: TargetDurationSec;
  trackId: string;
  keepOriginalAudio: boolean;
  /** null until analysis finishes. */
  timeline: Timeline | null;
  /** Real length of the timeline (can be under the target). */
  durationSec: number;
  /** Source videos that were moved or deleted (Relink). */
  missing: string[];
  /** Picked photos not yet turned into still videos (Analyzing does it). */
  pendingPhotos: string[];
  /** 'reel' = auto highlights on the beat; 'long' = whole clips (YouTube edit). */
  mode: EditMode;
  /** Order of the videos in the edit: by filming date, or as given (web). */
  clipOrder: ClipOrder;
};

/**
 * Everything an Undo in Studio puts back: the auto-edit inputs and the
 * timeline (which may hold hand edits the inputs can't rebuild).
 */
export type EditSnapshot = Pick<
  EditState,
  'preset' | 'targetDurationSec' | 'trackId' | 'timeline' | 'durationSec'
> &
  Partial<Pick<EditState, 'mode'>>;

export function snapshotEdit(s: EditState): EditSnapshot {
  return {
    preset: s.preset,
    targetDurationSec: s.targetDurationSec,
    trackId: s.trackId,
    timeline: s.timeline,
    durationSec: s.durationSec,
    mode: s.mode,
  };
}

export type EditActions = {
  /** Undo in Studio: back to an earlier snapshot, exactly (no rebuild). */
  restoreEdit: (snapshot: EditSnapshot) => void;
  /**
   * New edit from freshly picked videos (and photos), in
   * [clipOrder] (by filming date unless the order was chosen).
   */
  startNew: (
    sourceUris: string[],
    photoUris?: string[],
    mode?: EditMode,
    clipOrder?: ClipOrder,
  ) => void;
  /** Photos turned into still videos: [sourceUris] now lists those. */
  photosReady: (sourceUris: string[]) => void;
  /** Analysis done: score, select and build the timeline. */
  setSignals: (signals: ClipSignals[]) => void;
  setPreset: (preset: PresetId) => void;
  /**
   * Video type (web Edit video): re-makes the edit as a highlight reel
   * (9:16, on the beat) or a long video (whole clips, 16:9, no music).
   */
  setMode: (mode: EditMode) => void;
  setTarget: (target: TargetDurationSec) => void;
  /** New music → re-cut on its beat grid (replaces hand edits, like style). */
  setTrack: (trackId: string) => void;
  /**
   * The track's start point changed (a host song's Start at): the auto
   * edit is made again from there. Long edits just move the music.
   */
  refreshMusic: () => void;
  setKeepOriginalAudio: (keep: boolean) => void;
  /** The edit's cover (Share); saved with the timeline. */
  setCover: (cover: Timeline['cover']) => void;
  /** Reopen a saved project; its timeline is kept as saved. */
  openProject: (
    project: Project,
    signals: ClipSignals[],
    missing?: string[],
  ) => void;
  /**
   * Relink: the lost source [from] was picked again as [to]. Its
   * clips keep their place; [signals] (if read) bring back re-scoring.
   */
  relink: (
    from: string,
    to: string,
    durationSec: number,
    signals: ClipSignals | null,
  ) => void;
  markSaved: (projectId: string, createdAt: number) => void;
  /**
   * Editor "Done": replaces the clips with hand-edited ones. A later
   * length/style/music change re-runs the auto-edit and replaces them.
   */
  applyClips: (clips: TimelineClip[]) => void;
  /**
   * Add clips (Edit video): new source videos and their analysis join the
   * edit without re-making it; [clips] is the edit with their moments in.
   */
  addSources: (signals: ClipSignals[], clips: TimelineClip[]) => void;
  /**
   * Cut on the beat on / off (Video settings): [clips] already moved to
   * the new grid (engine/trim `regrid`).
   */
  setSnap: (snap: boolean, clips: TimelineClip[]) => void;
  /**
   * Editor "Done" after a music change: hand-edited clips (already re-cut
   * to the track with `retime`) plus the new track, without re-running the
   * auto-edit.
   */
  applyClipsWithTrack: (
    clips: TimelineClip[],
    trackId: string,
    /** Cut on the beat after the change; default: as before. */
    snap?: boolean,
  ) => void;
  /** Text tool: the edit's texts, kept inside the edit. */
  setOverlays: (overlays: TextOverlay[]) => void;
  /** Format tool: the output shape; clips not set fill it. */
  setAspect: (aspect: Aspect) => void;
  /** Music on/off (no music = the clips' own sound at full level). */
  setMusicOff: (off: boolean) => void;
  /** Music muted / unmuted: the track stays, silent (the lane's menu). */
  setMusicMuted: (muted: boolean) => void;
  /** Duck the music under speech. */
  setDuck: (duck: boolean) => void;
  /**
   * A Short from the long edit being worked on: the highlight engine on
   * the footage it kept, 9:16, 30 s, music on. A new edit (not saved yet).
   */
  startShortFromLong: () => boolean;
  /** Chapters: the edit's named markers. */
  setMarkers: (markers: ChapterMarker[]) => void;
};

/** Shape of a new highlight reel when its clips have no clear shape; saved edits keep theirs. */
export const NEW_REEL_ASPECT: Aspect = '9:16';

/**
 * A new edit's shape: the one most of its clip time has (upright phone
 * clips → 9:16, owner 2026-12-01), else the mode's default.
 */
export function newEditAspect(
  signals: readonly ClipSignals[],
  mode: EditState['mode'],
): Aspect {
  return (
    aspectForClips(signals) ?? (mode === 'reel' ? NEW_REEL_ASPECT : '16:9')
  );
}

const initial: EditState = {
  projectId: null,
  createdAt: null,
  sourceUris: [],
  signals: [],
  preset: DEFAULT_PRESET,
  targetDurationSec: DEFAULT_TARGET_SEC,
  trackId: DEFAULT_TRACK_ID,
  keepOriginalAudio: true,
  timeline: null,
  durationSec: 0,
  missing: [],
  pendingPhotos: [],
  mode: 'reel',
  clipOrder: 'date',
};

/**
 * Re-runs the engine — pure and fast (< 300 ms for 20 clips), never
 * native analysis. No signals → no timeline.
 */
export function rebuild(
  s: EditState,
  features: Features = defaultFeatures(),
): Pick<EditState, 'timeline' | 'durationSec'> {
  if (s.signals.length === 0) return { timeline: null, durationSec: 0 };
  if (s.mode === 'long') {
    const order = (uri: string): number => {
      const i = s.sourceUris.indexOf(uri);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    const sorted = [...s.signals].sort((a, b) => order(a.uri) - order(b.uri));
    return buildLongTimeline(sorted, getTrack(s.trackId));
  }
  const { timeline, durationSec } = buildTimeline({
    clips: s.signals,
    preset: s.preset,
    targetDurationSec: s.targetDurationSec,
    track: getTrack(s.trackId),
    keepOriginalAudio: s.keepOriginalAudio,
    order: s.clipOrder,
    removed: s.timeline?.removed,
    snapToBeat: snapFor(s, features),
  });
  return { timeline, durationSec };
}

/**
 * Cut on the beat for a re-edit: a song without a sure beat always cuts
 * freely. Otherwise the edit keeps its choice, except that leaving such a
 * song brings the beat back. A new edit follows the mode.
 */
function snapFor(s: EditState, features: Features): boolean {
  if (!beatsAreSure(getTrack(s.trackId))) return false;
  if (!s.timeline) return features.autoBeatSnap;
  return (
    s.timeline.snapToBeat !== false ||
    !beatsAreSure(getTrack(s.timeline.music.trackId))
  );
}

const timelineLength = (t: Timeline): number => editLengthSec(t.clips);

/** Fill focus for a clip: its faces or motion. */
const focusFrom =
  (signals: readonly ClipSignals[]) =>
  (clip: TimelineClip): Focus => {
    // Positions are in the file's own frame: a turned clip starts centred,
    // a mirrored one mirrors them.
    if (clip.rotation) return CENTRE;
    const f = smartFocus(
      signals.find(x => x.uri === clip.uri),
      clip.inSec,
      clip.outSec,
    );
    return {
      x: clip.flipH ? 1 - f.x : f.x,
      y: clip.flipV ? 1 - f.y : f.y,
    };
  };

/**
 * [next] with the texts and output shape of [previous] (an auto edit
 * rebuilds the timeline without them), texts fitted to its length. Text
 * is never replaced by a re-edit; in a shape other than 16:9, clips the
 * user hasn't set fill the frame, centred on their faces or motion.
 */
function keepTexts(
  next: Timeline,
  previous: Timeline | null,
  signals: readonly ClipSignals[] = [],
  firstAspect: Aspect = next.aspect,
): Timeline {
  const texts = previous?.overlays ?? next.overlays;
  const aspect = previous?.aspect ?? firstAspect;
  const markers = previous?.markers ?? next.markers;
  const removed = previous?.removed ?? next.removed;
  return {
    ...next,
    aspect,
    ...(markers ? { markers } : {}),
    ...(removed?.length ? { removed } : {}),
    clips: clipsForAspect(next.clips, aspect, focusFrom(signals)),
    overlays: fitOverlays(texts, timelineLength(next)),
  };
}

export type EditStore = EditState & EditActions;
export type EditStoreApi = StoreApi<EditStore>;

/**
 * The edit being worked on. Each app makes one in its composition root
 * (and binds it to React there); tests make their own.
 */
export function createEditStore(
  /** The editing mode's features now (Standard or Advanced). */
  features: () => Features = defaultFeatures,
): EditStoreApi {
  return createStore<EditStore>()((set, get) => {
    /** [shape]: a new edit's shape, which replaces the one it had so far. */
    const update = (patch: Partial<EditState>, shape?: Aspect): void => {
      const next = { ...get(), ...patch };
      const built = rebuild(next, features());
      const previous = get().timeline;
      set({
        ...patch,
        ...built,
        timeline:
          built.timeline &&
          keepTexts(
            built.timeline,
            shape && previous ? { ...previous, aspect: shape } : previous,
            next.signals,
            shape ?? built.timeline.aspect,
          ),
      });
    };
    return {
      ...initial,
      startNew: (
        sourceUris,
        photoUris = [],
        mode = 'reel',
        clipOrder = 'date',
      ) =>
        set({
          ...initial,
          sourceUris,
          pendingPhotos: photoUris,
          mode,
          clipOrder,
        }),
      photosReady: sourceUris => set({ sourceUris, pendingPhotos: [] }),
      restoreEdit: snapshot => set({ ...snapshot }),
      // Analyzing calls this once per clip, so a new edit's shape follows all
      // the clips read so far. Saved edits (projectId set) keep theirs.
      setSignals: signals =>
        update(
          { signals },
          get().projectId === null
            ? newEditAspect(signals, get().mode)
            : undefined,
        ),
      setPreset: preset => update({ preset }),
      setMode: mode => {
        update({ mode });
        const t = get().timeline;
        if (!t) return;
        const aspect: Aspect = mode === 'long' ? '16:9' : NEW_REEL_ASPECT;
        set({
          timeline: {
            ...t,
            aspect,
            clips: clipsForAspect(t.clips, aspect, focusFrom(get().signals)),
          },
        });
      },
      setTarget: targetDurationSec => update({ targetDurationSec }),
      setTrack: trackId => {
        const s = get();
        const t = s.timeline;
        if (s.mode === 'long' && t) {
          // Long edits keep their cuts: just the music, turned on.
          const track = getTrack(trackId);
          set({
            trackId: track.id,
            timeline: {
              ...t,
              music: {
                trackId: track.id,
                uri: track.audioUri,
                startSec: musicStartOf(track),
                gainDb: t.music.gainDb,
              },
            },
          });
          return;
        }
        if (trackId !== s.trackId) update({ trackId });
      },
      refreshMusic: () => {
        const s = get();
        const t = s.timeline;
        if (!t) return;
        if (s.mode === 'long') {
          const track = getTrack(t.music.trackId);
          set({
            timeline: {
              ...t,
              music: { ...t.music, startSec: musicStartOf(track) },
            },
          });
          return;
        }
        update({});
      },
      setMusicOff: off => {
        const t = get().timeline;
        if (!t) return;
        const music = { ...t.music };
        if (off) music.off = true;
        else delete music.off;
        set({ timeline: { ...t, music } });
      },
      setMusicMuted: muted => {
        const t = get().timeline;
        if (!t) return;
        const music = { ...t.music };
        if (muted) music.muted = true;
        else delete music.muted;
        set({ timeline: { ...t, music } });
      },
      startShortFromLong: () => {
        const s = get();
        const t = s.timeline;
        if (!t || s.mode !== 'long') return false;
        const masked = shortSignals(t.clips, s.signals);
        if (masked.length === 0) return false;
        const next: EditState = {
          ...initial,
          sourceUris: masked.map(x => x.uri),
          signals: masked,
          preset: 'people',
          targetDurationSec: 30,
          trackId: t.music.off ? DEFAULT_TRACK_ID : s.trackId,
        };
        const built = rebuild(next, features());
        if (!built.timeline || built.timeline.clips.length === 0) return false;
        const clips = clipsForAspect(
          slideIntoKept(built.timeline.clips, t.clips),
          '9:16',
          focusFrom(s.signals),
        );
        const timeline: Timeline = { ...built.timeline, aspect: '9:16', clips };
        set({ ...next, timeline, durationSec: timelineLength(timeline) });
        return true;
      },
      setDuck: duck => {
        const t = get().timeline;
        if (!t) return;
        const music = { ...t.music };
        if (duck) music.duck = true;
        else delete music.duck;
        set({ timeline: { ...t, music } });
      },
      setMarkers: markers => {
        const t = get().timeline;
        if (!t) return;
        set({ timeline: { ...t, markers } });
      },
      // Doesn't change which moments are picked — just the render flag.
      setKeepOriginalAudio: keepOriginalAudio => {
        const t = get().timeline;
        set({
          keepOriginalAudio,
          timeline: t ? { ...t, keepOriginalAudio } : t,
        });
      },
      setCover: cover => {
        const t = get().timeline;
        if (!t) return;
        const next: Timeline = { ...t, cover };
        if (!cover) delete next.cover;
        set({ timeline: next });
      },
      openProject: (project, signals, missing = []) =>
        set({
          ...initial,
          missing,
          mode: project.timeline.mode ?? 'reel',
          clipOrder: project.timeline.clipOrder ?? 'date',
          projectId: project.id,
          createdAt: project.createdAt,
          sourceUris: project.sourceUris,
          signals,
          preset: project.preset,
          targetDurationSec: project.timeline.targetDurationSec,
          trackId: project.timeline.music.trackId,
          keepOriginalAudio: project.timeline.keepOriginalAudio,
          // Edits saved before unset clips filled every shape (3c61d43) drew
          // them fitted: a clip not quite the edit's shape got black bars in
          // the export (the dark viewer hid them in the app).
          timeline: {
            ...project.timeline,
            clips: clipsForAspect(
              project.timeline.clips,
              project.timeline.aspect,
              focusFrom(signals),
            ),
          },
          durationSec: timelineLength(project.timeline),
        }),
      relink: (from, to, durationSec, signals) => {
        const s = get();
        const t = s.timeline;
        set({
          missing: s.missing.filter(uri => uri !== from),
          sourceUris: s.sourceUris.map(uri => (uri === from ? to : uri)),
          signals: [
            ...s.signals.filter(x => x.uri !== from && x.uri !== to),
            ...(signals ? [signals] : []),
          ],
          timeline: t
            ? { ...t, clips: relinkClips(t.clips, from, to, durationSec) }
            : t,
        });
      },
      markSaved: (projectId, createdAt) => set({ projectId, createdAt }),
      applyClips: clips => {
        const t = get().timeline;
        if (!t || clips.length === 0) return;
        // A clip id gone from the edit = a delete (split, trim and move keep ids).
        const ids = new Set(clips.map(c => c.id));
        const gone = t.clips
          .filter(c => !ids.has(c.id))
          .map(c => ({ uri: c.uri, inSec: c.inSec, outSec: c.outSec }));
        const prev = gone.length
          ? { ...t, removed: [...(t.removed ?? []), ...gone] }
          : t;
        const timeline = keepTexts({ ...t, clips }, prev, get().signals);
        set({ timeline, durationSec: timelineLength(timeline) });
      },
      addSources: (signals, clips) => {
        const s = get();
        const t = s.timeline;
        if (!t || clips.length === 0) return;
        const fresh = signals.filter(
          x => !s.signals.some(o => o.uri === x.uri),
        );
        const timeline = keepTexts({ ...t, clips }, t, [
          ...s.signals,
          ...fresh,
        ]);
        set({
          signals: [...s.signals, ...fresh],
          sourceUris: [
            ...s.sourceUris,
            ...fresh.map(x => x.uri).filter(u => !s.sourceUris.includes(u)),
          ],
          timeline,
          durationSec: timelineLength(timeline),
        });
      },
      setSnap: (snap, clips) => {
        const t = get().timeline;
        if (!t || clips.length === 0) return;
        const next: Timeline = { ...t, clips };
        if (snap) delete next.snapToBeat;
        else next.snapToBeat = false;
        const timeline = keepTexts(next, t, get().signals);
        set({ timeline, durationSec: timelineLength(timeline) });
      },
      applyClipsWithTrack: (clips, trackId, snap) => {
        const t = get().timeline;
        if (!t || clips.length === 0) return;
        const track = getTrack(trackId);
        const base: Timeline = { ...t };
        if (snap === true) delete base.snapToBeat;
        else if (snap === false) base.snapToBeat = false;
        const timeline: Timeline = keepTexts(
          {
            ...base,
            clips,
            music: {
              trackId: track.id,
              uri: track.audioUri,
              startSec: musicStartOf(track),
              gainDb: t.music.gainDb, // the user's music level stays
            },
          },
          t,
        );
        set({
          trackId: track.id,
          timeline,
          durationSec: timelineLength(timeline),
        });
      },
      setAspect: aspect => {
        const t = get().timeline;
        if (!t) return;
        set({
          timeline: {
            ...t,
            aspect,
            clips: clipsForAspect(t.clips, aspect, focusFrom(get().signals)),
          },
        });
      },
      setOverlays: overlays => {
        const t = get().timeline;
        if (!t) return;
        set({ timeline: keepTexts({ ...t, overlays }, null) });
      },
    };
  });
}

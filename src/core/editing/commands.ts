import { parseAsk, stepLength } from '../engine/ask';
import { musicStartOf } from '../engine/beats';
import { retime } from '../engine/edit';
import { hasLook } from '../engine/look';
import { gridFor, regrid } from '../engine/trim';
import { getTrack, TRACKS } from '../catalog/music/tracks';
import type {
  Aspect,
  EditMode,
  PresetId,
  TargetDurationSec,
  Timeline,
} from '../types/timeline';
import type { EditState, EditStoreApi } from '../state/editStore';
import { beatsAreSure, type Track } from '../types/music';
import type { HistoryStoreApi } from '../state/historyStore';

/**
 * The big changes of an edit (length, style, shape, music), shared by Your
 * edit, the Ask box and Timeline. Each is one Undo step. They return
 * whether anything changed, and for an auto edit whether it replaced the
 * user's own changes (so the screen can say so).
 */

/** Clips the user changed, transitions or looks they chose (an auto edit replaces them). */
export const hasHandEdits = (tl: Timeline | null): boolean =>
  !!tl?.clips.some(c => c.origin === 'user' || c.transitionOut || hasLook(c));

/**
 * Whether cuts ignore the beat with [next] as the music: long edits and
 * songs without a sure beat always do; otherwise the edit keeps its
 * choice, except that leaving an unsure song brings the beat back.
 */
function cutsFreely(s: EditState, next: Track): boolean {
  if (s.mode === 'long' || !beatsAreSure(next)) return true;
  const t = s.timeline;
  if (!t || t.snapToBeat !== false) return false;
  return beatsAreSure(getTrack(t.music.trackId));
}

export type AutoEditResult = { changed: boolean; replaced: boolean };

const NOTHING: AutoEditResult = { changed: false, replaced: false };

/** The track after the current one, round the bundled list. */
export function nextTrackId(currentId: string): string {
  const i = TRACKS.findIndex(tr => tr.id === currentId);
  return (TRACKS[(i + 1) % TRACKS.length] ?? TRACKS[0]).id;
}

/**
 * What an "Ask about your edit" request did (engine/ask), for the app to
 * put into words (its i18n). `done` = something changed, so the answer
 * offers Undo.
 */
export type AskOutcome =
  | { kind: 'length'; sec: number; replaced: boolean; done: true }
  | { kind: 'style'; preset: PresetId; replaced: boolean; done: true }
  | { kind: 'shape'; aspect: Aspect; done: true }
  | { kind: 'music'; trackId: string; title: string; done: true }
  | {
      kind:
        | 'unknown'
        | 'undone'
        | 'nothingToUndo'
        | 'already'
        | 'shortest'
        | 'longest'
        | 'noRescore';
      done: false;
    };

export type EditCommands = {
  chooseLength: (sec: TargetDurationSec) => AutoEditResult;
  chooseStyle: (preset: PresetId) => AutoEditResult;
  chooseShape: (aspect: Aspect) => boolean;
  /**
   * New music; hand-edited edits keep their clips, re-cut to the new beats.
   * Removed or muted music comes back on (same track too).
   */
  chooseTrack: (trackId: string) => boolean;
  /**
   * The edit's track has a new start point (a host song's Start at): the
   * clips are cut again from there. One Undo step.
   */
  restartMusic: () => boolean;
  /** Music lane menu: Mute / Unmute (the track stays). One Undo step. */
  muteMusic: (muted: boolean) => boolean;
  /** Music lane menu: Remove music (no music until a track is chosen). */
  removeMusic: () => boolean;
  /**
   * Cut on the beat on / off (Video settings): the clips move to the other
   * grid (whole beats, or 0.1 s steps), keeping their order and looks.
   * Long videos always cut freely, so it does nothing there.
   */
  chooseSnap: (on: boolean) => boolean;
  /** Video type: Best parts (highlight reel) or Long video (whole clips). */
  chooseType: (mode: EditMode) => AutoEditResult;
  /**
   * Runs one "Ask about your edit" request. canRescore = every clip can
   * still be re-scored (none lost).
   */
  runAsk: (text: string, canRescore: boolean) => AskOutcome;
};

/** The edit's big changes, each one Undo step in [history]. */
export function createEditCommands({
  edit,
  history,
}: {
  edit: EditStoreApi;
  history: HistoryStoreApi;
}): EditCommands {
  /** Re-runs the auto edit after [apply]. */
  /** One Undo step, named [action] ("Undo length"). */
  const step = (action: string, apply: () => void): void =>
    history.getState().change(apply, '', Date.now(), { action });

  const reAutoEdit = (action: string, apply: () => void): AutoEditResult => {
    const replaced = hasHandEdits(edit.getState().timeline);
    step(action, apply);
    return { changed: true, replaced };
  };

  const chooseLength = (sec: TargetDurationSec): AutoEditResult => {
    if (edit.getState().targetDurationSec === sec) return NOTHING;
    return reAutoEdit('length', () => edit.getState().setTarget(sec));
  };

  const chooseStyle = (preset: PresetId): AutoEditResult => {
    if (edit.getState().preset === preset) return NOTHING;
    return reAutoEdit('style', () => edit.getState().setPreset(preset));
  };

  const chooseShape = (aspect: Aspect): boolean => {
    const store = edit.getState();
    if (!store.timeline || store.timeline.aspect === aspect) return false;
    step('size', () => store.setAspect(aspect));
    return true;
  };

  const chooseTrack = (trackId: string): boolean => {
    const store = edit.getState();
    const music = store.timeline?.music;
    const silent = music !== undefined && (music.off === true || music.muted);
    if (store.trackId === trackId && !silent) return false;
    const next = getTrack(trackId);
    step('music', () => {
      const s = edit.getState();
      if (s.trackId === trackId) {
        // Same track: just bring it back.
      } else if (hasHandEdits(s.timeline) && s.timeline) {
        const free = cutsFreely(s, next);
        s.applyClipsWithTrack(
          retime(s.timeline.clips, gridFor(next, musicStartOf(next), free)),
          trackId,
          s.mode === 'long' ? undefined : !free,
        );
      } else {
        s.setTrack(trackId);
      }
      edit.getState().setMusicOff(false);
      edit.getState().setMusicMuted(false);
    });
    return true;
  };

  const restartMusic = (): boolean => {
    const s = edit.getState();
    const t = s.timeline;
    if (!t || t.music.off) return false;
    const track = getTrack(t.music.trackId);
    if (Math.abs(musicStartOf(track) - t.music.startSec) < 1e-3) return false;
    step('music', () => {
      const now = edit.getState();
      if (now.mode !== 'long' && hasHandEdits(now.timeline) && now.timeline) {
        const free = cutsFreely(now, track);
        now.applyClipsWithTrack(
          retime(now.timeline.clips, gridFor(track, musicStartOf(track), free)),
          track.id,
          !free,
        );
      } else {
        now.refreshMusic();
      }
    });
    return true;
  };

  const muteMusic = (muted: boolean): boolean => {
    const t = edit.getState().timeline;
    if (!t || t.music.off || (t.music.muted === true) === muted) return false;
    step(muted ? 'musicMute' : 'musicUnmute', () =>
      edit.getState().setMusicMuted(muted),
    );
    return true;
  };

  const removeMusic = (): boolean => {
    const t = edit.getState().timeline;
    if (!t || t.music.off) return false;
    step('musicRemove', () => {
      edit.getState().setMusicMuted(false);
      edit.getState().setMusicOff(true);
    });
    return true;
  };

  const chooseType = (mode: EditMode): AutoEditResult => {
    if (edit.getState().mode === mode) return NOTHING;
    return reAutoEdit('type', () => edit.getState().setMode(mode));
  };

  const chooseSnap = (on: boolean): boolean => {
    const s = edit.getState();
    const t = s.timeline;
    if (!t || s.mode === 'long' || (t.snapToBeat !== false) === on) {
      return false;
    }
    const track = getTrack(t.music.trackId);
    // A song without a sure beat has no grid to cut on.
    if (on && !beatsAreSure(track)) return false;
    // Off → on: from the 0.1 s grid to the beats; on → off: the other way.
    const from = gridFor(track, t.music.startSec, on);
    const to = gridFor(track, t.music.startSec, !on);
    const moved = regrid(t.clips, from, to);
    step('beat', () => edit.getState().setSnap(on, moved));
    return true;
  };

  const runAsk = (text: string, canRescore: boolean): AskOutcome => {
    const command = parseAsk(text);
    if (!command) return { kind: 'unknown', done: false };
    const store = edit.getState();
    const already: AskOutcome = { kind: 'already', done: false };
    switch (command.kind) {
      case 'undo':
        return history.getState().undo()
          ? { kind: 'undone', done: false }
          : { kind: 'nothingToUndo', done: false };
      case 'music': {
        const id = nextTrackId(store.trackId);
        chooseTrack(id);
        return {
          kind: 'music',
          trackId: id,
          title: getTrack(id).title,
          done: true,
        };
      }
      case 'shape':
        return chooseShape(command.aspect)
          ? { kind: 'shape', aspect: command.aspect, done: true }
          : already;
      case 'length':
      case 'shorter':
      case 'longer': {
        if (!canRescore) return { kind: 'noRescore', done: false };
        const sec =
          command.kind === 'length'
            ? command.sec
            : stepLength(store.targetDurationSec, command.kind);
        if (sec === null) {
          return {
            kind: command.kind === 'shorter' ? 'shortest' : 'longest',
            done: false,
          };
        }
        const r = chooseLength(sec);
        return r.changed
          ? { kind: 'length', sec, replaced: r.replaced, done: true }
          : already;
      }
      case 'style': {
        if (!canRescore) return { kind: 'noRescore', done: false };
        const r = chooseStyle(command.preset);
        return r.changed
          ? {
              kind: 'style',
              preset: command.preset,
              replaced: r.replaced,
              done: true,
            }
          : already;
      }
    }
  };

  return {
    chooseLength,
    chooseStyle,
    chooseShape,
    chooseTrack,
    restartMusic,
    muteMusic,
    removeMusic,
    chooseSnap,
    chooseType,
    runAsk,
  };
}

import type { IncomingVideo } from '../../host/incoming';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from 'react';
import { useKeyTarget, usePhone } from '../../app/frame';
import {
  editIdOf,
  useExportAsked,
  useView,
  useViewActions,
} from '../../app/view';
import { getTrack } from 'stellar-core/catalog/music/tracks';
import {
  beatSecOf,
  beatsOf,
  editSecOf,
  isInstant,
  newEffectBeats,
  setAllTransitions,
  setMatchCut,
  setTransitionOut,
  speedOf,
  stepsPerBeat,
} from 'stellar-core/engine/edit';
import {
  frameZoomOf,
  setClipSpeed,
  stepFrameZoom,
} from 'stellar-core/engine/clipTools';
import { clipStarts, playheadAfter } from 'stellar-core/editing/clipCommands';
import { relayout } from 'stellar-core/engine/edit';
import {
  effectOf,
  toggleEffect,
  updateEffect,
  applyEffectToAll,
  clipsWithEffect,
  removeEffectFromAll,
} from 'stellar-core/engine/effects';
import { lookOf, resetLook, setLook } from 'stellar-core/engine/look';
import {
  addText,
  dragTextTime,
  isBlank,
  newTextId,
  removeText,
  setTextEdge,
  textShowSec,
  updateText,
} from 'stellar-core/engine/text';
import {
  DEFAULT_TEXT_STYLE_ID,
  getTextStyle,
} from 'stellar-core/catalog/text/styles';
import { FILTERS } from 'stellar-core/catalog/looks/filters';
import { PRESETS } from 'stellar-core/engine/presets';
import {
  MIN_GAP,
  rampFractionAt,
  rampSpeedAt,
  rampTimeAt,
} from 'stellar-core/engine/speed';
import {
  beatFractions,
  pointNear,
  speedText,
} from 'stellar-core/editing/speedCurve';
import {
  bestPart,
  gridFor,
  setClipRange,
  trimBounds,
} from 'stellar-core/engine/trim';
import {
  addPartAt,
  dropMoment,
  keepSpare,
  trimSpares,
  type Spare,
} from 'stellar-core/engine/moments';
import { videoOrder } from 'stellar-core/editing/bestParts';
import {
  aspectRatio,
  smartFocus,
  uprightSize,
} from 'stellar-core/engine/frame';
import { forNative } from 'stellar-core/engine/native';
import type { StillFraming } from 'stellar-media-web';
import type {
  TextOverlay,
  Timeline,
  TimelineClip,
  TransitionType,
} from 'stellar-core/types/timeline';
import { clipsFrameRate } from 'stellar-core/utils/exportSize';
import { formatDuration } from 'stellar-core/utils/format';
import {
  nextRedo,
  nextUndo,
  type HistoryLabel,
} from 'stellar-core/state/historyStore';
import { useStore } from 'zustand';
import { useAddOn, useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Icon } from '../../ui/Icon';
import { Menu } from '../../ui/Menu';
import page from '../../ui/page.module.css';
import { useToast } from '../../ui/Toast';
import { TopBar } from '../../ui/TopBar';
import { clipTitle } from '../making-video/makingRows';
import { clipStates } from '../making-video/makingRows';
import type { PendingClip } from 'stellar-core/state/pendingClipsStore';
import { useAddVideos } from '../../host/useAddVideos';
import { ClipBin, type BinSource } from './ClipBin';
import { ClipPanel, type ClipPanelInfo, type ClipTab } from './ClipPanel';
import { EffectsPanel } from './EffectsPanel';
import { ExportDialog } from './ExportDialog';
import { LookPanel } from './LookPanel';
import { TextPanel } from './TextPanel';
import { ShortcutsDialog } from './EditorDialogs';
import { EditorTopBar } from './EditorTopBar';
import styles from './EditVideoScreen.module.css';
import {
  clipIndexAt,
  clockText,
  cutFrom,
  cutTimes,
  FRAME_SEC,
} from './editTime';
import { SPEED_STILLS, SpeedCurve } from './SpeedCurve';
import {
  CUSTOM,
  addPoint,
  draftFor,
  firstPoint,
  nudgePoint,
  removePoint,
  speedOf as draftSpeed,
  type SpeedDraft,
} from './speedDraft';
import { SpeedPanel } from './SpeedPanel';
import { usePreviewFrames } from './usePreviewFrames';
import { TransitionPanel } from './TransitionPanel';
import { TransitionStage } from './TransitionStage';
import { MusicPicker } from './MusicPicker';
import { TrimPanel, type BestAnswer } from './TrimPanel';
import { TRIM_STILLS, TrimStrip, type Span } from './TrimStrip';
import { TrimStage } from './TrimStage';
import { FramePan } from './FramePan';
import {
  actionFor,
  keyBelongsToTarget,
  shortcutOf,
  type EditorAction,
} from './editorKeys';
import { PhoneClipHead, PhoneToolbar, type PhoneTool } from './PhoneToolbar';
import { ProjectPanel } from './ProjectPanel';
import { ResizeHandle } from './ResizeHandle';
import {
  Timeline as TimelineView,
  type TimelineClipView,
  type TimelineControls,
} from './Timeline';
import { useEditPlayer } from './useEditPlayer';
import { useFileNames, useStills, useWaveform } from './useEditMedia';
import { UNSAVED_ID, useOpenEdit } from './useOpenEdit';
import { useSettled } from './useSettled';
import { Viewer } from './Viewer';

const t = strings.edit;
/** When an Undo step was made (outside render: called from handlers). */
const stepTime = (): number => Date.now();

/** The player follows edits this long after they stop (as on the phone). */
const PLAYER_DEBOUNCE_MS = 150;
/** Saved to Recent edits this long after changes stop (as on the phone). */
const SAVE_DEBOUNCE_MS = 600;
/** Stills on the timeline and in the bin, px wide. */
const STILL_WIDTH = 160;
/** Placeholder ids for the host's videos still loading (services.incoming). */
const INCOMING = 'incoming:';
/** Timeline height: at the start, and the room the viewer keeps. */
const TIMELINE_START = 300;
const TIMELINE_MIN = 220;
const VIEWER_MIN = 260;
const HEIGHT_KEY = 'stellar.edit.timelineHeight';
/** Transition previews: stills this wide, this far from the cut (s). */
const CUT_STILL_WIDTH = 480;
const CUT_STILL_SEC = 1.4;
/** Match cut: clip A's last frame; clip B searched this far each way (as on the phone). */
const LAST_FRAME_SEC = 1 / 30;
const MATCH_SEARCH_SEC = 1.5;
/** Speed's curve panel is at least this tall (360 by default). */
const SPEED_PANEL_MIN = 360;
/** Keys that change the edit (they work before the player is ready). */
const EDITING: ReadonlySet<EditorAction> = new Set([
  'shortcuts',
  'zoomIn',
  'zoomOut',
  'fit',
  'fullscreen',
  'undo',
  'redo',
  'split',
  'duplicate',
  'delete',
  'deleteForward',
  'moveLeft',
  'moveRight',
  'deselect',
]);

/** A clip's still: the middle of its part. */
const stillAt = (clip: { uri: string; inSec: number; outSec: number }) => ({
  uri: clip.uri,
  sec: (clip.inSec + clip.outSec) / 2,
});

const BIN_KEY = 'stellar.edit.binShown';
/** Filter swatches: three to a row in the 344 inspector, sharp on Retina. */
const SWATCH_WIDTH = 200;
/** Swatch rows kept for clips looked at lately, so Filters reopens at once. */
const SWATCH_ROWS_KEPT = 6;
/** Per editor (its media engine): another editor's uris name other files. */
const swatchRowsOf = new WeakMap<object, Map<string, Record<string, string>>>();

/** Lets the page draw between swatches: each one is a few ms of pixel work. */
const breather = (): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, 0));

type ClipToolDraft = {
  kind: 'look' | 'effects' | 'transition';
  clipId: string;
  clips: TimelineClip[];
  /** Filters for every clip (This clip / All clips). */
  all: boolean;
};
type TextDraft = {
  kind: 'text';
  overlays: TextOverlay[];
  textId: string | null;
  /** Why Add did nothing, or null. */
  note: string | null;
};
type ToolDraft = ClipToolDraft | TextDraft;

function savedBinShown(): boolean {
  try {
    return localStorage.getItem(BIN_KEY) !== 'false';
  } catch {
    return true;
  }
}

function savedHeight(): number {
  try {
    const saved = Number(localStorage.getItem(HEIGHT_KEY));
    return saved > 0 ? saved : TIMELINE_START;
  } catch {
    return TIMELINE_START;
  }
}

/**
 * Edit video: the one editing screen. Opens with the
 * video playing and Export a click away (Export comes with its step); the
 * phone's bottom bar becomes the inspector on the right, the timeline gets
 * the full width under a resize handle, and every action has a key.
 */
export function EditVideoScreen(): ReactElement {
  const view = useView();
  const id = editIdOf(view);
  const { go, back, close, requestClose } = useViewActions();
  const keyTarget = useKeyTarget();
  const services = useServices();
  const addOn = useAddOn();
  const { edit, history, commands, projectService } = services;
  const clipCommands = services.clips;
  const { adder } = services;
  const open = useOpenEdit(id);
  // A new edit being made: its clips load on the timeline; the edit (cut
  // again after each clip) stays out of sight until it's made.
  const makingView = view.name === 'making';

  const storeTimeline = useStore(edit, s => s.timeline);
  const timeline = makingView ? null : storeTimeline;
  const signals = useStore(edit, s => s.signals);
  const missing = useStore(edit, s => s.missing);
  const sourceUris = useStore(edit, s => s.sourceUris);
  const preset = useStore(edit, s => s.preset);
  const pending = useStore(services.pending, s => s.pending);
  const target = useStore(edit, s => s.targetDurationSec);
  const mode = useStore(edit, s => s.mode);
  const projectId = useStore(edit, s => s.projectId);
  const canUndo = useStore(history, s => s.past.length > 0);
  const canRedo = useStore(history, s => s.future.length > 0);
  const undoStep = useStore(history, nextUndo);
  const redoStep = useStore(history, nextRedo);
  const stepText = (step: HistoryLabel | null): string | null =>
    step ? t.steps[step.action]?.(step.clip) ?? null : null;
  const [dialog, setDialog] = useState<'keys' | null>(null);
  const [binShown, setBinShown] = useState(savedBinShown);
  const timelineControls = useRef<TimelineControls | null>(null);
  const viewerElement = useRef<HTMLElement>(null);
  const [toast, showToast] = useToast();
  const exportHeight = useStore(services.exportPrefs, s => s.height);
  const exportFps = useStore(services.exportPrefs, s => s.fps);
  const editingMode = useStore(services.editingMode, s => s.mode);
  const limits = useMemo(() => services.media.getEncoderLimits(), [services]);
  const [sizeAsk, setSizeAsk] = useState(0);
  /** Narrow window: the Video settings are shown under the strip. */
  // Phone: Video settings show in the dock (the chip or Style opens them),
  // and a picked clip's More shows its Clip panel there.
  const phone = usePhone();
  const [narrowSettings, setNarrowSettings] = useState(false);
  const [clipMore, setClipMore] = useState(false);
  // Trim (phone Trim, owner 2026-12-02): a draft of the whole edit while
  // every part of one video is shaped; Done keeps it as one Undo step.
  const [trim, setTrim] = useState<{
    uri: string;
    clips: TimelineClip[];
    spares: Spare[];
    /** Parts deleted here: they stay dashed. */
    deleted: Spare[];
    /** The selected box (a clip id) or spare (a spare id). */
    id: string | null;
    best: Span | null;
    answer: BestAnswer | null;
  } | null>(null);
  // Speed (/edit/:id/speed): a draft for one clip; the point
  // selected on its curve is kept apart (selecting changes nothing).
  const [speed, setSpeed] = useState<SpeedDraft | null>(null);
  // Filters / Effects / Text: a draft of the
  // clips or texts the viewer plays until Done (one Undo step).
  const [tool, setTool] = useState<ToolDraft | null>(null);
  const [swatches, setSwatches] = useState<{
    key: string;
    stills: Record<string, string>;
  }>({ key: '', stills: {} });
  const [exporting, setExporting] = useState(false);
  const [speedPoint, setSpeedPoint] = useState(0);
  // Transition: the cut after this clip is open in the
  // inspector; its preview loop plays with Space.
  const [cutId, setCutId] = useState<string | null>(null);
  const [cutPlaying, setCutPlaying] = useState(false);
  // Trim's picture (TrimStage): the frame under a dragged edge, or the
  // selected part playing on a loop; a drag pauses it and plays on after.
  const [trimPlaying, setTrimPlaying] = useState(false);
  const [trimScrub, setTrimScrub] = useState<number | null>(null);
  // Trim's playhead: where Play starts the whole clip (null: loop the part)
  // and where it is now (tenths, so the strip redraws ~10× a second).
  const [trimFrom, setTrimFrom] = useState<number | null>(null);
  const [trimHead, setTrimHead] = useState<number | null>(null);
  const trimResume = useRef(false);
  const [matching, setMatching] = useState(false);
  const speedRoute = view.name === 'speed';
  /** The picked clip, by id (it stays picked through Undo and moves). */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The texts as a lane drag began (each step starts from them). */
  const textDragBase = useRef<TextOverlay[] | null>(null);
  // Where the last effect toggle parked the playhead (a lead-in before the
  // effect) and the beat it was put on: toggling again from there keeps that
  // beat, instead of the lead-in moving it a beat earlier each time.
  const effectPark = useRef<{ sec: number; beat: number } | null>(null);
  // The Music lane's picker or menu.
  const [lookSection, setLookSection] = useState<'filters' | 'adjust'>(
    'filters',
  );
  const [musicUi, setMusicUi] = useState<
    { kind: 'picker' } | { kind: 'menu'; at: { x: number; y: number } } | null
  >(null);
  const [menu, setMenu] = useState<{
    index: number;
    at: { x: number; y: number };
  } | null>(null);
  const [timelineHeight, setTimelineHeight] = useState(savedHeight);
  const ready = open.status === 'ready' && timeline !== null;
  const long = mode === 'long';
  const onBeat = !long && timeline?.snapToBeat !== false;
  const track = getTrack(timeline?.music.trackId ?? '');
  // A new edit being made: the timeline shows an empty edit with one
  // loading block per picked clip; the real clips replace them once made.
  const making = useStore(services.maker);
  const makingTimeline = useMemo<Timeline | null>(
    () =>
      makingView
        ? {
            version: 2,
            clips: [],
            music: {
              trackId: track.id,
              uri: track.audioUri,
              startSec: 0,
              gainDb: 0,
            },
            targetDurationSec: target,
            keepOriginalAudio: true,
            originalGainDb: -14,
            fadeOutSec: 1,
            aspect: '9:16',
            themeId: null,
            overlays: [],
          }
        : null,
    [makingView, track, target],
  );
  // Placeholders on the timeline for the videos not in the edit yet: the
  // host's still downloading ("45% Loading") or failed (Retry / Remove),
  // and the ones being analysed: the run's (before the edit shows and while
  // it keeps reading into it) and the ones Add clips is reading
  // (services.pending).
  const incomingVideos = useStore(services.incoming, s => s.videos);
  const chosenClips = useStore(services.chosen, s => s.clips);
  const blocksWithoutStills = useMemo<PendingClip[]>(() => {
    const hostThumb = (uri: string): string | null =>
      chosenClips.find(c => c.uri === uri)?.thumbnail ?? null;
    const notIn = (v: IncomingVideo): PendingClip => ({
      id: `incoming:${v.id}`,
      uri: v.uri ?? v.id,
      name: v.name,
      thumbnail: v.thumbnail,
      progress: v.progress,
      status: v.status === 'failed' ? 'failed' : 'reading',
      stage: 'loading',
    });
    const states = clipStates(making);
    /** The run is still reading videos into the shown edit. */
    const runReading =
      !makingView &&
      (making.status === 'reading' || making.status === 'finishing');
    const analysing = (
      uri: string,
      name?: string,
      downloaded?: number | null,
    ): PendingClip[] => {
      const i = making.uris.indexOf(uri);
      const state = i >= 0 ? states[i] : 'pending';
      if (state === 'skipped') return []; // left out of the edit
      if (!makingView && (i < 0 || state === 'done')) return []; // in the edit
      return [
        {
          id: `making:${uri}`,
          uri,
          ...(name === undefined ? {} : { name }),
          thumbnail: hostThumb(uri),
          progress:
            state === 'done'
              ? 1
              : state === 'now'
              ? making.reading[i] ?? 0
              : null,
          status: 'reading',
          stage: 'analysing',
          // Still coming in while it's analysed: the fainter bar.
          ...(downloaded !== null && downloaded !== undefined && downloaded < 1
            ? { downloaded }
            : {}),
        },
      ];
    };
    // Videos the editor was handed directly (no host loading): the run's own.
    const runs =
      incomingVideos.length === 0
        ? making.uris.flatMap(uri => analysing(uri))
        : incomingVideos.flatMap(v =>
            v.status === 'handed' && v.uri
              ? analysing(v.uri, v.name, v.progress)
              : [notIn(v)],
          );
    if (makingView) return runs;
    // The edit shows: the run's videos still being read (in the host's
    // order with the downloads), then the ones Add clips is reading.
    const fromRun = runReading
      ? runs
      : incomingVideos.filter(v => v.status !== 'handed').map(notIn);
    return [
      ...fromRun,
      ...pending.map(p => ({ ...p, thumbnail: hostThumb(p.uri) })),
    ];
  }, [makingView, making, incomingVideos, chosenClips, pending]);
  // A frame of each read video that has no picture from the host.
  const blockStillRequests = blocksWithoutStills
    .filter(b => !b.thumbnail && b.stage !== 'loading')
    .map(b => ({ uri: b.uri, sec: 1 }));
  const blockStills = useStills(blockStillRequests, STILL_WIDTH);
  const blocks: PendingClip[] = blocksWithoutStills.map(b =>
    b.thumbnail || b.stage === 'loading'
      ? b
      : { ...b, thumbnail: blockStills.srcOf({ uri: b.uri, sec: 1 }) ?? null },
  );
  /** Videos still on their way in (downloading): Export and Best parts wait. */
  const loadingCount = blocks.filter(
    b =>
      b.status === 'reading' &&
      (b.stage === 'loading' || b.downloaded !== undefined),
  ).length;
  /** Anything not in the edit yet, failed ones included (Retry / Remove first). */
  const notInEdit = blocks.length;
  const laneTimeline = timeline ?? makingTimeline;
  const musicStart = timeline?.music.startSec ?? 0;
  const grid = useMemo(
    () => gridFor(track, musicStart, !onBeat),
    [track, musicStart, onBeat],
  );
  /** The beats in edit seconds (the timeline marks them). */
  const beatSecs = useMemo(
    () => grid.map(b => b - musicStart),
    [grid, musicStart],
  );

  // While Speed is open the player plays the edit as Apply would leave it.
  const speedIndex =
    speed && timeline
      ? timeline.clips.findIndex(c => c.id === speed.clipId)
      : -1;
  const speedOpen = speedRoute && speed !== null && speedIndex >= 0;
  const speedClips = useMemo(
    () =>
      speedOpen && speed && timeline
        ? setClipSpeed(timeline.clips, grid, speedIndex, draftSpeed(speed))
        : null,
    [speedOpen, speed, timeline, grid, speedIndex],
  );
  const viewed = useMemo(() => {
    if (!timeline) return timeline;
    if (speedClips) return { ...timeline, clips: speedClips };
    if (tool?.kind === 'text') return { ...timeline, overlays: tool.overlays };
    if (tool) return { ...timeline, clips: tool.clips };
    return timeline;
  }, [timeline, speedClips, tool]);
  // /speed with nothing to show (reloaded, or the clip went): the editor.
  useEffect(() => {
    if (speedRoute && ready && !speedOpen && id) {
      go({ name: 'edit', id }, { replace: true });
    }
  }, [speedRoute, ready, speedOpen, id, go]);

  // An unsaved edit gets its address once it is saved.
  useEffect(() => {
    if (
      id === UNSAVED_ID &&
      projectId &&
      (view.name === 'edit' ||
        view.name === 'speed' ||
        view.name === 'bestParts')
    ) {
      go({ ...view, id: projectId }, { replace: true });
    }
  }, [id, projectId, view, go]);

  // The player follows the edit, a moment after changes stop. Videos
  // waiting for access hold it back (it would fail to read them).
  const settledForPlayer = useSettled(
    ready ? viewed : null,
    PLAYER_DEBOUNCE_MS,
  );
  // The player draws the clips only (TextLayer draws the texts), so a text
  // change must not reload it: that flickered the picture on every keystroke.
  const playerKey = settledForPlayer
    ? JSON.stringify({ ...settledForPlayer, overlays: [] })
    : null;
  const playerTimeline = useMemo(
    () =>
      settledForPlayer && missing.length === 0
        ? forNative(settledForPlayer, signals)
        : null,
    // Keyed on playerKey (the edit without its texts), not settledForPlayer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playerKey, signals, missing.length],
  );
  const host = useRef<HTMLDivElement>(null);
  const player = useEditPlayer({
    host,
    timeline: playerTimeline,
    makePlayer: services.makePlayer,
    // Never plays by itself: the edit opens paused on its first frame.
    autoplay: false,
    // A clip that joins before the playhead keeps the same picture on.
    follow: playheadAfter,
  });

  // Saved to Recent edits once changes settle (not on opening).
  const settledForSave = useSettled(timeline, SAVE_DEBOUNCE_MS);
  const openedWith = useRef<Timeline | null>(null);
  useEffect(() => {
    if (ready && openedWith.current === null) {
      openedWith.current = edit.getState().timeline;
    }
  }, [ready, edit]);
  useEffect(() => {
    if (
      settledForSave &&
      openedWith.current &&
      settledForSave !== openedWith.current
    ) {
      openedWith.current = settledForSave;
      void projectService.saveCurrentEditQuietly();
    }
  }, [settledForSave, projectService]);
  // Leaving before the save settled: save now.
  useEffect(
    () => () => {
      const now = edit.getState().timeline;
      if (now && openedWith.current && now !== openedWith.current) {
        void projectService.saveCurrentEditQuietly();
      }
    },
    [edit, projectService],
  );

  // Pictures: one still per clip (the timeline) and per video (the bin).
  const clips = useMemo(() => timeline?.clips ?? [], [timeline]);
  const clipStills = useStills(clips.map(stillAt), STILL_WIDTH);
  const trimSource = trim
    ? trim.clips.find(c => c.uri === trim.uri) ?? null
    : null;
  const trimSourceSec = trimSource
    ? signals.find(x => x.uri === trimSource.uri)?.durationSec ??
      trimSource.sourceDurationSec ??
      trimSource.outSec
    : 0;
  const trimStillRequests = trimSource
    ? Array.from({ length: TRIM_STILLS }, (_, i) => ({
        uri: trimSource.uri,
        sec: ((i + 0.5) * trimSourceSec) / TRIM_STILLS,
      }))
    : [];
  const trimStills = useStills(trimStillRequests, STILL_WIDTH);
  const speedSource = speedOpen ? clips[speedIndex] : null;
  const speedStillRequests = speedSource
    ? Array.from({ length: SPEED_STILLS }, (_, i) => ({
        uri: speedSource.uri,
        sec:
          speedSource.inSec +
          ((i + 0.5) * (speedSource.outSec - speedSource.inSec)) / SPEED_STILLS,
      }))
    : [];
  const speedStills = useStills(speedStillRequests, STILL_WIDTH);
  const binRequests = sourceUris.map(uri => {
    const first = clips.find(c => c.uri === uri);
    return first ? stillAt(first) : { uri, sec: 1 };
  });
  const binStills = useStills(binRequests, STILL_WIDTH);
  // Videos being added are named on their placeholders too.
  const nameUris = useMemo(
    () => [...sourceUris, ...pending.map(p => p.uri)],
    [sourceUris, pending],
  );
  const names = useFileNames(nameUris);
  const editSec = useMemo(
    () => clips.reduce((sum, c) => sum + editSecOf(c), 0),
    [clips],
  );
  const totalSec = player.durationSec > 0 ? player.durationSec : editSec;
  const waveform = useWaveform(timeline?.music ?? null, editSec);

  const nameOf = (uri: string): string => {
    const name = names.get(uri);
    return name ? clipTitle(name) : t.bin.clipName(sourceUris.indexOf(uri) + 1);
  };

  const clipViews: TimelineClipView[] = clips.map((clip, i) => ({
    still: clipStills.srcOf(stillAt(clip)),
    label: t.timeline.clipLabel(i + 1, nameOf(clip.uri)),
    spoken: t.clip.option(i + 1, nameOf(clip.uri), editSecOf(clip).toFixed(1)),
  }));

  const binSources: BinSource[] = sourceUris.map((uri, i) => {
    const length =
      signals.find(s => s.uri === uri)?.durationSec ??
      clips.find(c => c.uri === uri)?.sourceDurationSec;
    return {
      uri,
      name: nameOf(uri),
      lengthText:
        length === undefined ? t.bin.unknownLength : formatDuration(length),
      parts: clips.filter(c => c.uri === uri).length,
      still: binStills.srcOf(binRequests[i]),
      missing: missing.includes(uri),
    };
  });

  // The picked clip and what its changes do to the picking.
  const found = clips.findIndex(c => c.id === selectedId);
  const selected = found >= 0 ? found : null;
  const pickIndex = (index: number | null): void => {
    const clip = index === null ? null : edit.getState().timeline?.clips[index];
    setSelectedId(clip?.id ?? null);
  };
  const cuts = useMemo(() => cutTimes(clips), [clips]);
  const select = (index: number | null): void => {
    setCutId(null);
    pickIndex(index);
    if (index === null) return;
    // An open clip tab follows the newly picked clip (its own draft stays).
    const clip = clips[index];
    if (tool && tool.kind !== 'text' && clip && clip.id !== tool.clipId) {
      if (tool.kind === 'transition') {
        // The cut after it; for the last clip, the one before it.
        openCut(index === clips.length - 1 ? index - 1 : index, clip.id);
        return;
      }
      setTool({ ...tool, clipId: clip.id });
    }
    // Show the clip, unless the playhead is in it already.
    const now = player.now();
    if (now < cuts[index] || now >= cuts[index + 1]) player.seek(cuts[index]);
  };
  // Trim: a draft of the whole edit (every part of the clip's video);
  // Done applies it as one Undo step, Cancel or Esc leaves it.
  const trimIndex = trim ? trim.clips.findIndex(c => c.id === trim.id) : -1;
  // A new part (or Trim closing) starts still, on its first frame.
  const trimKey = trim ? `${trim.uri}|${trim.id}` : null;
  const [trimKeySeen, setTrimKeySeen] = useState(trimKey);
  if (trimKey !== trimKeySeen) {
    setTrimKeySeen(trimKey);
    setTrimPlaying(false);
    setTrimScrub(null);
    setTrimFrom(null);
    setTrimHead(null);
  }
  const trimClip = trim && trimIndex >= 0 ? trim.clips[trimIndex] : null;
  const trimTitle = trim
    ? trimClip
      ? t.trim.title(trimIndex + 1, nameOf(trim.uri))
      : nameOf(trim.uri)
    : '';
  const sourceSecOf = (clip: TimelineClip): number =>
    signals.find(x => x.uri === clip.uri)?.durationSec ??
    clip.sourceDurationSec ??
    clip.outSec;
  const sparesOf = (
    uri: string,
    draft: TimelineClip[],
    deleted: Spare[],
  ): Spare[] =>
    trimSpares(
      draft,
      signals.find(x => x.uri === uri),
      PRESETS[preset],
      grid,
      deleted,
      undefined,
      editingMode,
    );
  const bestFor = (
    draft: TimelineClip[],
    index: number,
  ): Pick<NonNullable<typeof trim>, 'best' | 'answer'> => {
    const clip = draft[index];
    const found = signals.find(x => x.uri === clip.uri);
    if (!found) return { best: null, answer: { kind: 'noSignals' } };
    const part = bestPart(
      found,
      PRESETS[preset],
      clip.outSec - clip.inSec,
      trimBounds(draft, index, sourceSecOf(clip)),
      editingMode,
    );
    if (!part) return { best: null, answer: { kind: 'none' } };
    return {
      best: { inSec: part.inSec, outSec: part.outSec },
      answer: {
        kind: 'found',
        inSec: part.inSec,
        outSec: part.outSec,
        why: t.trim.why(t.trim.reasons(part.reasons, part.faceCount)),
      },
    };
  };
  // The host's picker opens above the editor: the preview stops.
  const picking = useStore(services.hostPick, s => s.active !== null);
  useEffect(() => {
    if (picking) player.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when picking starts
  }, [picking]);
  const openTrim = (index: number | null, find: boolean): void => {
    const at = index ?? clipIndexAt(cuts, player.now());
    const clip = clips[at];
    if (!clip) return;
    if (speedRoute) closeSpeed();
    setCutId(null);
    player.pause();
    setSelectedId(clip.id);
    setTrim({
      uri: clip.uri,
      clips,
      spares: sparesOf(clip.uri, clips, []),
      deleted: [],
      id: clip.id,
      ...(find ? bestFor(clips, at) : { best: null, answer: null }),
    });
  };
  /** A changed draft: new spares around it, [id] selected. */
  const setTrimClips = (
    draft: TimelineClip[],
    id: string | null,
    deleted?: Spare[],
  ): void =>
    setTrim(d => {
      if (!d) return d;
      const gone = deleted ?? d.deleted;
      return {
        ...d,
        clips: draft,
        deleted: gone,
        spares: sparesOf(d.uri, draft, gone),
        id,
        best: null,
        answer: null,
      };
    });
  const findBest = (): void => {
    if (!trim || trimIndex < 0) return;
    setTrim({ ...trim, ...bestFor(trim.clips, trimIndex) });
  };
  const doneTrim = (): void => {
    if (!trim) return;
    const next = trim.clips;
    if (JSON.stringify(next) !== JSON.stringify(clips)) {
      const at = next.findIndex(c => c.id === trim.id);
      history
        .getState()
        .change(() => edit.getState().applyClips(next), '', Date.now(), {
          action: 'trim',
          clip: (at >= 0 ? at : trimIndex) + 1,
        });
    }
    if (trim.id && next.some(c => c.id === trim.id)) setSelectedId(trim.id);
    setTrim(null);
  };
  const deleteTrimPart = (id: string): void => {
    if (!trim) return;
    const i = trim.clips.findIndex(c => c.id === id);
    const dropped = i >= 0 ? dropMoment(trim.clips, grid, i) : null;
    if (!dropped) {
      if (i >= 0) showToast(t.trim.lastPart);
      return;
    }
    // It stays as a dashed box, selected, so Add to edit brings it back.
    setTrimClips(dropped.clips, dropped.spare.id, [
      ...trim.deleted,
      dropped.spare,
    ]);
  };
  const addTrimSpare = (id: string): void => {
    if (!trim) return;
    const spare = trim.spares.find(sp => sp.id === id);
    if (!spare) return;
    const kept = keepSpare(
      trim.clips,
      grid,
      spare,
      videoOrder(signals, trim.clips),
    );
    setTrimClips(kept.clips, kept.clips[kept.index].id);
  };
  const addTrimPartAt = (sec: number): void => {
    if (!trim || !trimSource) return;
    const added = addPartAt(
      trim.clips,
      grid,
      trim.uri,
      sec,
      trimSourceSec,
      videoOrder(signals, trim.clips),
      onBeat,
    );
    if (!added) {
      showToast(t.trim.noRoom);
      return;
    }
    setTrimClips(added.clips, added.clips[added.index].id);
  };

  // Speed: a draft until Apply speed (one Undo step); Cancel,
  // Esc or Back leaves it. Presets and the snap switch are the add-on's.
  const speedPlugin = addOn?.speed ?? null;
  const beatSec = onBeat ? beatSecOf(grid) : null;
  const openSpeed = (index: number | null): void => {
    const at = index ?? clipIndexAt(cuts, player.now());
    const clip = clips[at];
    if (!clip) return;
    player.pause();
    setTrim(null);
    setCutId(null);
    setSelectedId(clip.id);
    const draft = draftFor(clip);
    setSpeed(draft);
    setSpeedPoint(firstPoint(draft.points));
    player.seek(cuts[at]);
    if (!speedRoute && id) go({ name: 'speed', id });
  };
  const closeSpeed = (): void => {
    if (speedRoute) back();
  };
  const applySpeed = (): void => {
    if (!speed || speedIndex < 0) return;
    if (clipCommands.setSpeed(speedIndex, draftSpeed(speed)) !== null) {
      showToast(t.speed.applied(speedIndex + 1));
    }
    closeSpeed();
  };
  const speedSpan = speedSource ? speedSource.outSec - speedSource.inSec : 0;
  const snapped = (points: SpeedDraft['points']): SpeedDraft['points'] =>
    speedPlugin && speed?.snap && beatSec
      ? speedPlugin.snapToBeats(points, speedSpan, beatSec)
      : points;
  const changeSpeed = (patch: Partial<SpeedDraft>): void =>
    setSpeed(d => (d ? { ...d, ...patch } : d));
  const removeSpeedPoint = (): void => {
    if (!speed) return;
    const r = removePoint(speed.points, speedPoint);
    if (!r) return;
    changeSpeed({ points: r.points, preset: CUSTOM });
    setSpeedPoint(r.selected);
  };
  /** Speed's keys: ↑ ↓ speed, ← → point, ⌫ removes. */
  const speedKey = (event: KeyboardEvent): boolean => {
    if (!speedOpen || !speed) return false;
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    const inCurve =
      event.target instanceof Element &&
      event.target.closest('[data-speed-curve]') !== null;
    if (!inCurve && keyBelongsToTarget(event.target, event)) return false;
    const remove = event.key === 'Backspace' || event.key === 'Delete';
    if (speed.mode !== 'ramp') {
      // Never the clip's Delete while Speed is open.
      if (remove) event.preventDefault();
      return remove;
    }
    const points = speed.points;
    const at = Math.min(speedPoint, points.length - 1);
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const dir = event.key === 'ArrowUp' ? 1 : -1;
      changeSpeed({ points: nudgePoint(points, at, dir), preset: CUSTOM });
    } else if (event.key === 'ArrowLeft') {
      setSpeedPoint(Math.max(0, at - 1));
    } else if (event.key === 'ArrowRight') {
      setSpeedPoint(Math.min(points.length - 1, at + 1));
    } else if (remove) {
      removeSpeedPoint();
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  };

  // Transition (owner 2026-12-02: a tab of the clip's panel):
  // a cut dot, the toolbar's Transition or the tab opens the cut after the
  // clip (before it, for the last clip) as a draft of the clips, like
  // Effects; Done keeps it as one Undo step. Centre on the beat is the
  // add-on's.
  const cutClips = tool?.kind === 'transition' ? tool.clips : clips;
  const cutFound =
    tool?.kind === 'transition' && cutId !== null
      ? cutClips.findIndex(c => c.id === cutId)
      : -1;
  const cutIndex =
    cutFound >= 0 && cutFound < cutClips.length - 1 ? cutFound : null;
  const cutA = cutIndex === null ? null : cutClips[cutIndex];
  const cutB = cutIndex === null ? null : cutClips[cutIndex + 1];
  const cutType: TransitionType = cutA?.transitionOut?.type ?? 'cut';
  // Lengths are in beats of the controls; on the 0.1 s grid one is 0.5 s.
  const perBeat = stepsPerBeat(grid);
  const cutBeats = (cutA?.transitionOut?.beats || perBeat) / perBeat;
  const cutAlign = cutA?.transitionOut?.align;
  const transitionPlugin = addOn?.transitions ?? null;
  const gridBeatSec = beatSecOf(grid);
  /**
   * The cut after clip [index] in the Transition tab (a draft) of clip
   * [owner] (by default clip [index]; the last clip shows the cut before it).
   */
  const openCut = (index: number, owner?: string): void => {
    const draft = tool && tool.kind !== 'text' ? tool.clips : clips;
    const clip = draft[index];
    if (!clip || index >= draft.length - 1) return;
    if (speedRoute) closeSpeed();
    setTrim(null);
    setSelectedId(owner ?? clip.id);
    player.pause();
    setCutPlaying(false);
    setCutId(clip.id);
    setTool({
      kind: 'transition',
      clipId: owner ?? clip.id,
      clips: draft,
      all: false,
    });
    player.seek(cuts[index + 1]);
  };

  const setCut = (
    type: TransitionType,
    beats: number,
    align = cutAlign,
  ): void => {
    if (cutIndex === null) return;
    const at = cutIndex;
    editClips(d =>
      setTransitionOut(d.clips, grid, at, {
        type,
        beats: isInstant(type) ? 0 : beats * perBeat,
        ...(align ? { align } : {}),
      }),
    );
  };
  /** Match cut: clip B moves to the frame most like clip A's last one. */
  const matchCut = async (a: TimelineClip, b: TimelineClip): Promise<void> => {
    setMatching(true);
    const span = b.outSec - b.inSec;
    const latest = Math.max(0, sourceSecOf(b) - span);
    const indexNow = (): number => cutClips.findIndex(c => c.id === a.id);
    try {
      const found = await services.media.matchFrame({
        uriA: a.uri,
        atSecA: Math.max(a.inSec, a.outSec - LAST_FRAME_SEC),
        uriB: b.uri,
        fromSec: Math.max(0, b.inSec - MATCH_SEARCH_SEC),
        toSec: Math.min(latest, b.inSec + MATCH_SEARCH_SEC),
        preferSec: b.inSec,
      });
      const i = indexNow();
      if (i >= 0) editClips(d => setMatchCut(d.clips, grid, i, found.sec));
    } catch {
      showToast(t.transition.matchFailed);
      const i = indexNow();
      if (i >= 0) {
        editClips(d =>
          setTransitionOut(d.clips, grid, i, { type: 'match', beats: 0 }),
        );
      }
    } finally {
      setMatching(false);
    }
  };
  const chooseTransition = (type: TransitionType): void => {
    if (!cutA || !cutB || matching) return;
    if (type === 'match') void matchCut(cutA, cutB);
    else setCut(type, cutBeats);
  };
  const cutStillRequests =
    cutA && cutB
      ? [
          {
            uri: cutA.uri,
            sec: Math.max(
              cutA.inSec,
              cutA.outSec - CUT_STILL_SEC * speedOf(cutA),
            ),
          },
          {
            uri: cutA.uri,
            sec: Math.max(cutA.inSec, cutA.outSec - LAST_FRAME_SEC),
          },
          { uri: cutB.uri, sec: cutB.inSec },
          {
            uri: cutB.uri,
            sec: Math.min(
              cutB.outSec,
              cutB.inSec + CUT_STILL_SEC * speedOf(cutB),
            ),
          },
        ]
      : [];
  const cutStills = useStills(cutStillRequests, CUT_STILL_WIDTH);
  const cutSrcs = cutStillRequests.map(r => cutStills.srcOf(r) ?? null);
  const stillFrames = usePreviewFrames(cutSrcs);
  // Each clip framed as the player and export draw it (Fit / Fill, focus).
  const previewFrames = useMemo(() => {
    if (!stillFrames || !cutA || !cutB) return stillFrames;
    const framing = (c: TimelineClip): StillFraming => ({
      fill: c.fit === 'fill',
      focus: c.focus,
      crop: c.crop,
      turn: c.rotation,
      flipH: c.flipH,
      flipV: c.flipV,
    });
    return { ...stillFrames, framingA: framing(cutA), framingB: framing(cutB) };
  }, [stillFrames, cutA, cutB]);
  /** A cut's keys: ↑ ↓ the previous / next cut, Space plays. */
  const cutKey = (event: KeyboardEvent): boolean => {
    if (cutIndex === null) return false;
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    if (keyBelongsToTarget(event.target, event)) return false;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const next = cutIndex + (event.key === 'ArrowUp' ? -1 : 1);
      if (next >= 0 && next < clips.length - 1) openCut(next);
    } else if (event.key === ' ') {
      if (!event.repeat) setCutPlaying(p => !p);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  };

  // Best parts: its own page, the picked clip selected there.
  const openBestParts = (index: number | null): void => {
    // Best parts compares every video: it waits until they're all in.
    if (notInEdit > 0) {
      showToast(t.adding.waiting(loadingCount > 0 ? loadingCount : notInEdit));
      return;
    }
    const clip = index === null ? null : clips[index];
    if (id) go({ name: 'bestParts', id, clipId: clip?.id ?? null });
  };

  // Add clips: +, ⌘O. The host hands the videos over (onRequestFiles).
  const addVideos = useAddVideos(r =>
    showToast(
      (r.added === 0 && r.unreadable === 0 && r.same > 0
        ? t.adding.allSame
        : r.added === 0
        ? t.adding.noneAdded
        : t.adding.added(r.added) +
          (r.unreadable > 0 ? t.adding.unreadable(r.unreadable) : '')) +
        (r.same > 0 && r.added > 0 ? t.adding.skippedSame(r.same) : ''),
    ),
  );
  const addPart = (uri: string, at: number): void => {
    const placed = adder.addPartAt(uri, at);
    if (placed === null) showToast(t.adding.noPart);
    else {
      pickIndex(placed);
      showToast(t.adding.partAdded(placed + 1));
    }
  };

  const split = (): void => {
    const at = clipCommands.splitAt(player.now());
    if (at === null) showToast(t.clip.noSplit);
    else {
      pickIndex(at);
      showToast(t.clip.didSplit);
    }
  };
  const cut = (side: 'start' | 'end'): void => {
    const at = clipCommands.cutAt(player.now(), side);
    if (at === null) showToast(t.clip.noCut);
    else {
      pickIndex(at);
      showToast(t.clip.didCut);
    }
  };
  const duplicate = (index: number | null): void => {
    if (index === null) return;
    const at = clipCommands.duplicate(index);
    if (at !== null) {
      pickIndex(at);
      showToast(t.clip.duplicated);
    }
  };
  const remove = (index: number | null): void => {
    if (index === null) return;
    const goneId = clips[index]?.id;
    const at = clipCommands.remove(index);
    if (at === null) showToast(t.clip.lastClip);
    else {
      // An open clip tool's draft drops the clip too (it kept playing in the gap).
      setTool(d =>
        !d || d.kind === 'text'
          ? d
          : d.clipId === goneId
          ? null
          : {
              ...d,
              clips: relayout(
                d.clips.filter(c => c.id !== goneId),
                grid,
              ),
            },
      );
      setSelectedId(null);
      showToast(t.clip.deleted);
    }
  };
  const move = (from: number, to: number): void => {
    const at = clipCommands.move(from, to);
    if (at !== null) {
      pickIndex(at);
      showToast(t.clip.moved(at + 1));
    }
  };

  // Keys, never while typing or inside a control
  // that uses the key itself.
  const actions: Record<EditorAction, () => void> = {
    playPause: () => (trim ? toggleTrim() : player.toggle()),
    shuttleForward: player.play,
    shuttleStop: player.pause,
    // Playing backwards isn't built yet: J steps back a second.
    shuttleBack: () => player.seek(Math.max(0, player.now() - 1)),
    frameBack: () => {
      player.pause();
      player.seek(Math.max(0, player.now() - FRAME_SEC));
    },
    frameForward: () => {
      player.pause();
      player.seek(Math.min(totalSec, player.now() + FRAME_SEC));
    },
    secondBack: () => player.seek(Math.max(0, player.now() - 1)),
    secondForward: () => player.seek(Math.min(totalSec, player.now() + 1)),
    prevCut: () => player.seek(cutFrom(cuts, player.now(), -1)),
    nextCut: () => player.seek(cutFrom(cuts, player.now(), 1)),
    toStart: () => player.seek(0),
    toEnd: () => player.seek(totalSec),
    // Trim holds a draft of the whole edit: no other edits under it.
    undo: () => void (trim ? null : history.getState().undo()),
    redo: () => void (trim ? null : history.getState().redo()),
    split: () => void (trim ? null : split()),
    duplicate: () => void (trim ? null : duplicate(selected)),
    // While trimming, Delete takes the selected part out of the draft.
    delete: () => (trim ? deleteTrimPart(trim.id ?? '') : remove(selected)),
    deleteForward: () =>
      trim ? deleteTrimPart(trim.id ?? '') : remove(selected),
    moveLeft: () => {
      if (!trim && selected !== null && selected > 0) {
        move(selected, selected - 1);
      }
    },
    moveRight: () => {
      if (!trim && selected !== null) move(selected, selected + 1);
    },
    deselect: () =>
      tool
        ? setTool(null)
        : speedOpen
        ? closeSpeed()
        : trim
        ? setTrim(null)
        : setSelectedId(null),
    // Trim, Find best part, Add clips and Export open with their steps.
    trim: () => openTrim(selected, false),
    bestPart: () => (trim ? findBest() : openTrim(selected, true)),
    addClips: () => addVideos.open?.(),
    export: () => {
      if (exportable()) {
        player.pause();
        setExporting(true);
      }
    },
    zoomIn: () => timelineControls.current?.zoomIn(),
    zoomOut: () => timelineControls.current?.zoomOut(),
    fit: () => timelineControls.current?.fit(),
    fullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void viewerElement.current?.requestFullscreen();
    },
    shortcuts: () => setDialog('keys'),
  };
  const toggleBin = (): void => {
    setBinShown(shown => {
      try {
        localStorage.setItem(BIN_KEY, String(!shown));
      } catch {
        // only a convenience
      }
      return !shown;
    });
  };
  // Kept current as each change shows (layout effect), so a key pressed
  // right after it acts on what is on screen.
  const actionsRef = useRef(actions);
  const speedKeyRef = useRef(speedKey);
  const cutKeyRef = useRef(cutKey);
  useLayoutEffect(() => {
    actionsRef.current = actions;
    speedKeyRef.current = speedKey;
    cutKeyRef.current = cutKey;
  });
  // Play works once the edit has clips, its videos are readable and the
  // player has loaded it. Videos still loading, being analysed or failed
  // don't hold it back: the preview plays what's in, and each video that
  // comes in joins it where it goes, playing on (only Export and Best
  // parts wait for them).
  const canPlay =
    player.status === 'ready' && ready && !makingView && missing.length === 0;
  const makingRef = useRef(makingView);
  useLayoutEffect(() => {
    makingRef.current = makingView;
  }, [makingView]);
  const canPlayRef = useRef(canPlay);
  useLayoutEffect(() => {
    canPlayRef.current = canPlay;
  }, [canPlay]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (speedKeyRef.current(event)) return;
      if (cutKeyRef.current(event)) return;
      const action = actionFor(event);
      if (!action || keyBelongsToTarget(event.target, event)) return;
      event.preventDefault();
      const editing = EDITING.has(action);
      // Nothing to change or play while the edit is still being made.
      if (makingRef.current) return;
      if (!editing && !canPlayRef.current) return;
      if (event.repeat && (editing || action === 'playPause')) return;
      actionsRef.current[action]();
    };
    const listen = (event: Event): void => {
      if (event instanceof KeyboardEvent) onKey(event);
    };
    keyTarget.addEventListener('keydown', listen);
    return () => keyTarget.removeEventListener('keydown', listen);
  }, [keyTarget]);

  const changeHeight = (height: number): void => {
    setTimelineHeight(height);
    try {
      localStorage.setItem(HEIGHT_KEY, String(height));
    } catch {
      // a remembered height is only a convenience
    }
  };
  const maxTimeline = Math.max(
    TIMELINE_MIN,
    // The editor's height, not the window's: the host may show it in part of a page.
    (keyTarget instanceof HTMLElement
      ? keyTarget.clientHeight
      : window.innerHeight) -
      64 -
      VIEWER_MIN,
  );

  // ── Filters, Effects, Text ──────────────────────────────────────────
  // Saving needs every clip's video and the edit on screen.
  const exportable = (): boolean =>
    ready && missing.length === 0 && !opening && notInEdit === 0;
  // The host's export(): Export opens as if the user pressed it, as soon as
  // it can (a call while the preview still loads waits for it).
  const [exportAsked, exportServed] = useExportAsked();
  // As exportable(), which can't run here: `opening` comes later.
  const canExport = ready && missing.length === 0 && notInEdit === 0;
  useEffect(() => {
    if (!exportAsked || !canExport) return;
    exportServed();
    actionsRef.current.export();
  }, [exportAsked, canExport, exportServed]);
  const toolIndex =
    tool && tool.kind !== 'text'
      ? tool.clips.findIndex(c => c.id === tool.clipId)
      : -1;
  const toolClip =
    tool && tool.kind !== 'text' ? tool.clips[toolIndex] ?? null : null;
  const openClipTool = (
    kind: 'look' | 'effects',
    index: number | null,
  ): void => {
    const clip = clips[index ?? 0];
    if (!clip) return;
    // This clip by default (QA 2026-12-03); All clips is the panel's choice.
    setTool({ kind, clipId: clip.id, clips, all: false });
  };
  const openText = (): void =>
    setTool({
      kind: 'text',
      overlays: timeline?.overlays ?? [],
      textId: timeline?.overlays[0]?.id ?? null,
      note: null,
    });
  /** A new text at the playhead in [overlays] (the Text tool's draft). */
  const textAdded = (
    overlays: TextOverlay[],
    styleId: string,
  ): Pick<TextDraft, 'overlays' | 'textId' | 'note'> => {
    const textId = newTextId();
    const next = addText(overlays, {
      id: textId,
      style: getTextStyle(styleId),
      // Blank: the words field opens empty, "Add text" shows until typed.
      text: '',
      atSec: player.now(),
      editSec: totalSec,
      // Two beats, or about 2 s with Cut on the beat off.
      lengthSec: onBeat ? 2 * beatSecOf(grid) : 2,
    });
    if (!next) {
      return {
        overlays,
        textId: overlays[0]?.id ?? null,
        note: overlays.length > 0 ? t.text.full : t.text.tooShort,
      };
    }
    const o = next.find(x => x.id === textId);
    if (o) player.seek(o.startSec + 0.6);
    return { overlays: next, textId, note: null };
  };
  /** "+ Text" on the timeline: the Text tool with a new text at the playhead. */
  const addTextHere = (): void => {
    player.pause();
    // Add to the open draft, not the saved texts: starting from the saved
    // ones dropped the draft's moves and stretches (owner's bug report).
    const base =
      tool?.kind === 'text' ? tool.overlays : timeline?.overlays ?? [];
    setTool({ kind: 'text', ...textAdded(base, DEFAULT_TEXT_STYLE_ID) });
  };
  const editClips = (change: (draft: ClipToolDraft) => TimelineClip[]): void =>
    setTool(d => (d && d.kind !== 'text' ? { ...d, clips: change(d) } : d));
  const editTexts = (patch: Partial<TextDraft>): void =>
    setTool(d => (d?.kind === 'text' ? { ...d, ...patch } : d));
  const changeLook = (look: Parameters<typeof setLook>[2]): void =>
    editClips(d => {
      const i = d.clips.findIndex(c => c.id === d.clipId);
      const now = lookOf(d.clips[i]);
      return setLook(d.clips, d.all ? 'all' : i, {
        filterId: now.filterId || undefined,
        filterIntensity: now.filterIntensity,
        adjust: now.adjust,
        ...look,
      });
    });
  const keepTool = (): void => {
    if (!tool) return;
    const label =
      tool.kind === 'text'
        ? { action: 'text' }
        : {
            action: tool.kind,
            clip: tool.kind === 'look' && tool.all ? undefined : toolIndex + 1,
          };
    history
      .getState()
      .change(
        () =>
          tool.kind === 'text'
            ? edit
                .getState()
                .setOverlays(tool.overlays.filter(o => !isBlank(o)))
            : edit.getState().applyClips(tool.clips),
        '',
        stepTime(),
        label,
      );
    setTool(null);
  };
  // Swatches: the clip's middle frame through each filter.
  const swatchClip = tool?.kind === 'look' ? toolClip : null;
  const swatchUri = swatchClip?.uri;
  const swatchSec = swatchClip ? (swatchClip.inSec + swatchClip.outSec) / 2 : 0;
  useEffect(() => {
    if (!swatchUri) return;
    let live = true;
    const key = `${swatchUri}|${swatchSec}`;
    const { media } = services;
    let swatchRows = swatchRowsOf.get(media);
    if (!swatchRows) {
      swatchRows = new Map();
      swatchRowsOf.set(media, swatchRows);
    }
    const rows = swatchRows;
    // Made one at a time (one decode, then each filter on its pixels) and
    // shown at most once a frame: all at once froze a phone for a second.
    const row: Record<string, string> = { ...rows.get(key) };
    let frame = 0;
    const show = (): void => {
      frame = 0;
      if (live) setSwatches({ key, stills: { ...row } });
    };
    const put = (id: string, src: string): void => {
      row[id] = src;
      if (live && frame === 0) frame = requestAnimationFrame(show);
    };
    show();
    void (async () => {
      const jobs: [string, () => Promise<string>][] = [
        ['', () => media.getThumbnail(swatchUri, swatchSec, SWATCH_WIDTH)],
        ...FILTERS.map((f): [string, () => Promise<string>] => [
          f.id,
          () =>
            media.getFilterThumbnail(swatchUri, swatchSec, f.id, SWATCH_WIDTH),
        ]),
      ];
      for (const [id, make] of jobs) {
        if (!live) return;
        if (row[id]) continue;
        try {
          put(id, await make());
        } catch {
          // No swatch for this one: the name stands alone.
        }
        await breather();
      }
      rows.delete(key);
      rows.set(key, row);
      if (rows.size > SWATCH_ROWS_KEPT) {
        const oldest = rows.keys().next().value;
        if (oldest !== undefined) rows.delete(oldest);
      }
    })();
    return () => {
      live = false;
      if (frame) cancelAnimationFrame(frame);
    };
  }, [swatchUri, swatchSec, services]);

  const afterRemake = (r: { changed: boolean; replaced: boolean }): void => {
    if (r.changed && r.replaced) showToast(t.replaced);
  };

  /** Trim's Play / Pause: pausing keeps the frame and resumes from it. */
  const toggleTrim = (): void => {
    if (trimPlaying && trimFrom !== null && trimHead !== null) {
      setTrimScrub(trimHead);
      setTrimFrom(trimHead);
    } else if (!trimPlaying) {
      setTrimScrub(null);
    }
    setTrimPlaying(p => !p);
  };

  if (!makingView && (open.status === 'notFound' || open.status === 'failed')) {
    const lost = open.status === 'notFound';
    return (
      <>
        <TopBar onClose={() => close({ reason: 'user' })} />
        <div className={page.page}>
          <h1 className={page.title}>{lost ? t.notFound : t.openFailed}</h1>
          <p className={page.body}>
            {lost ? t.notFoundBody : t.openFailedBody}
          </p>
          <button
            type="button"
            className={page.link}
            onClick={() => close({ reason: 'user' })}
          >
            {strings.closeEditor}
            <Icon name="close" size={18} />
          </button>
        </div>
      </>
    );
  }

  const aspect = timeline?.aspect ?? '9:16';
  const lengthText = long
    ? formatDuration(editSec)
    : t.settings.lengthValue(target);
  // The timeline shows as soon as the edit is open: clip pictures and the
  // waveform fill in as they're made.
  const opening = !ready;

  // While making, only a spinner: the timeline shows the clips loading.
  // While making: the first video's picture, a spinner over it (the
  // timeline shows each video loading).
  const firstPicture = blocks.find(b => b.thumbnail)?.thumbnail ?? null;
  const overlay = makingView ? (
    <div className={styles.makingPoster}>
      {firstPicture ? <img src={firstPicture} alt="" /> : null}
      <span
        className={styles.spinner}
        role="status"
        aria-label={strings.making.loading}
      />
    </div>
  ) : opening ? (
    <div className={styles.opening} role="status">
      <span className={styles.spinner} aria-hidden="true" />
      <p>{t.opening(open.title)}</p>
    </div>
  ) : missing.length > 0 ? (
    <p className={styles.note}>{t.viewer.waiting}</p>
  ) : player.status === 'failed' ? (
    <p className={styles.note}>
      {player.errorCode === 'E_UNSUPPORTED_CODEC'
        ? t.viewer.failedCodec
        : t.viewer.failed}
    </p>
  ) : null;

  const selectedClip = selected === null ? null : clips[selected];
  // A picked clip closes the settings; letting it go closes its More.
  if (selected !== null && narrowSettings) setNarrowSettings(false);
  if (selected === null && clipMore) setClipMore(false);
  /** The clip's upright source size (its turn applied), or null when unknown. */
  function sourceSizeOf(
    clip: TimelineClip,
  ): { width: number; height: number } | null {
    const sig = signals.find(x => x.uri === clip.uri);
    if (!sig || sig.width <= 0 || sig.height <= 0) return null;
    return uprightSize(
      sig.width,
      sig.height,
      (sig.rotation ?? 0) + (clip.rotation ?? 0),
    );
  }

  function clipPanelInfo(clip: TimelineClip): ClipPanelInfo {
    const src = sourceSizeOf(clip);
    const zoom = src ? frameZoomOf(clip, src, aspect) : null;
    const index = clips.indexOf(clip);
    const onBeat = !long && timeline?.snapToBeat !== false;
    const grid = gridFor(track, timeline?.music.startSec ?? 0, !onBeat);
    const source =
      signals.find(x => x.uri === clip.uri)?.durationSec ??
      clip.sourceDurationSec;
    return {
      number: index + 1,
      name: nameOf(clip.uri),
      meta: t.clip.meta(
        editSecOf(clip).toFixed(1),
        onBeat ? beatsOf(clip, beatSecOf(grid)) : null,
        onBeat,
      ),
      from: t.clip.fromRange(
        nameOf(clip.uri),
        clockText(clip.inSec),
        clockText(clip.outSec),
        source === undefined ? t.bin.unknownLength : formatDuration(source),
      ),
      speed:
        (clip.speedRamp?.length ?? 0) > 1
          ? t.clip.ramp
          : speedText(clip.speed ?? 1),
      volume: clip.volume ?? 1,
      soundOn: timeline?.keepOriginalAudio ?? true,
      canDelete: clips.length > 1,
      fit: clip.fit === 'fill' ? 'fill' : 'fit',
      zoom:
        src && zoom !== null
          ? {
              value: zoom,
              in: stepFrameZoom(zoom, 1, src, aspect),
              out: stepFrameZoom(zoom, -1, src, aspect),
            }
          : null,
    };
  }
  const clipInfo = selectedClip ? clipPanelInfo(selectedClip) : null;

  // The selected clip's tabs (owner, 2026-12-02): Clip, Effects, Filters,
  // Adjust. Effects / Filters / Adjust are the clip's tool draft; moving
  // between them keeps the draft, the Clip tab keeps it (one Undo step).
  const inTabs =
    selectedClip !== null &&
    clipInfo !== null &&
    (!tool ||
      (tool.kind !== 'text' && !tool.all && tool.clipId === selectedClip.id));
  const clipTab: ClipTab =
    tool?.kind === 'effects'
      ? 'effects'
      : tool?.kind === 'transition'
      ? 'transition'
      : tool?.kind === 'look'
      ? lookSection
      : 'clip';
  const changeClipTab = (next: ClipTab): void => {
    if (next === 'filters' || next === 'adjust') setLookSection(next);
    if (next === 'clip') {
      if (tool && tool.kind !== 'text') {
        if (JSON.stringify(tool.clips) === JSON.stringify(clips)) setTool(null);
        else keepTool();
      }
      return;
    }
    if (next === 'transition') {
      // The cut after this clip; for the last clip, the one before it.
      if (selected === null) return;
      const last = selected === clips.length - 1;
      openCut(last ? selected - 1 : selected, clips[selected]?.id);
      return;
    }
    const kind = next === 'effects' ? 'effects' : 'look';
    if (tool && tool.kind !== 'text') setTool({ ...tool, kind, all: false });
    else openClipTool(kind, selected);
  };
  const withTabs = (body: ReactElement | null): ReactElement | null =>
    inTabs && selectedClip && clipInfo ? (
      <ClipPanel
        key={selectedClip.id}
        info={clipInfo}
        tab={clipTab}
        onTab={changeClipTab}
        hasCut={clips.length > 1}
        onDone={() => {
          if (tool) setTool(null);
          setSelectedId(null);
          setClipMore(false);
        }}
        onSplit={split}
        onCut={long ? cut : undefined}
        onDuplicate={() => duplicate(selected)}
        onTrim={() => openTrim(selected, false)}
        onSpeed={() => openSpeed(selected)}
        onDelete={() => remove(selected)}
        onVolume={v => {
          if (selected !== null) clipCommands.setVolume(selected, v);
        }}
        onFit={f => {
          if (selected === null) return;
          const c = clips[selected];
          clipCommands.setFit(
            selected,
            f,
            f === 'fill' && c && !c.focus
              ? smartFocus(
                  signals.find(x => x.uri === c.uri),
                  c.inSec,
                  c.outSec,
                )
              : undefined,
          );
        }}
        onZoom={z => {
          if (selected === null) return;
          const c = clips[selected];
          const src = c ? sourceSizeOf(c) : null;
          if (!c || !src) return;
          clipCommands.setZoom(
            selected,
            z,
            src,
            aspect,
            c.focus ??
              smartFocus(
                signals.find(x => x.uri === c.uri),
                c.inSec,
                c.outSec,
              ),
          );
        }}
      >
        {body}
      </ClipPanel>
    ) : (
      body
    );

  // Speed as Apply would leave it: length, beats, where each point plays.
  const speedAfter = speedClips?.[speedIndex] ?? null;
  const afterSpan = speedAfter ? speedAfter.outSec - speedAfter.inSec : 0;
  const speedStart = speedClips ? cutTimes(speedClips)[speedIndex] ?? 0 : 0;
  const shownPoints =
    speed?.mode === 'one'
      ? [
          { t: 0, speed: speed.one },
          { t: 1, speed: speed.one },
        ]
      : speed?.points ?? [];
  const speedAtSec = (sec: number): string | null => {
    if (!speed || !speedAfter) return null;
    const into = sec - speedStart;
    if (into < -0.01 || into > editSecOf(speedAfter) + 0.01) return null;
    const u = rampFractionAt(shownPoints, afterSpan, Math.max(0, into));
    return speedText(rampSpeedAt(shownPoints, u));
  };
  const speedPlays = speedAfter
    ? t.speed.plays(
        editSecOf(speedAfter).toFixed(1),
        beatSec
          ? speedAfter.beatCount ?? Math.round(editSecOf(speedAfter) / beatSec)
          : null,
      )
    : '';
  const pointAt = Math.min(speedPoint, Math.max(0, shownPoints.length - 1));
  const selectedPoint = shownPoints[pointAt];
  const trackName = track.credit
    ? `${track.title} · ${track.credit.artist}`
    : track.title;

  // Phone: the dock under the picture holds a panel (a tool, Trim, Speed,
  // a transition, Video settings, a clip's More) or else the tool bar.
  const phonePanel =
    tool !== null ||
    speedOpen ||
    cutIndex !== null ||
    trim !== null ||
    (selected === null ? narrowSettings : clipMore);
  const phoneTools = ((): ReactElement | null => {
    if (!phone || phonePanel || !timeline) return null;
    const p = t.phone;
    if (selectedClip && selected !== null && clipInfo) {
      const index = selected;
      const tools: PhoneTool[] = [
        {
          id: 'trim',
          label: p.trim,
          icon: 'trim',
          onSelect: () => openTrim(index, false),
        },
        { id: 'split', label: p.split, icon: 'split', onSelect: split },
        {
          id: 'speed',
          label: p.speed,
          icon: 'gauge',
          onSelect: () => openSpeed(index),
        },
        {
          id: 'parts',
          label: p.bestPart,
          icon: 'swap',
          onSelect: () => openBestParts(index),
        },
        {
          id: 'filters',
          label: p.filters,
          icon: 'filter',
          onSelect: () => {
            setLookSection('filters');
            openClipTool('look', index);
          },
        },
        {
          id: 'effects',
          label: p.effects,
          icon: 'sparkle',
          onSelect: () => openClipTool('effects', index),
        },
        {
          id: 'transition',
          label: p.transition,
          icon: 'transition',
          disabled: clips.length < 2,
          onSelect: () => changeClipTab('transition'),
        },
        {
          id: 'more',
          label: p.more,
          icon: 'more',
          onSelect: () => setClipMore(true),
        },
      ];
      return <PhoneToolbar label={p.clipTools} tools={tools} />;
    }
    const tools: PhoneTool[] = [
      ...(addVideos.open
        ? [
            {
              id: 'add',
              label: p.addClips,
              icon: 'plus' as const,
              onSelect: addVideos.open,
            },
          ]
        : []),
      {
        id: 'music',
        label: p.music,
        icon: 'music',
        onSelect: () => setMusicUi({ kind: 'picker' }),
      },
      {
        id: 'style',
        label: p.style,
        icon: 'sparkle',
        onSelect: () => setNarrowSettings(true),
      },
      { id: 'text', label: p.text, icon: 'text', onSelect: openText },
      {
        id: 'filters',
        label: p.filters,
        icon: 'filter',
        onSelect: () => {
          setLookSection('filters');
          openClipTool('look', null);
        },
      },
    ];
    return <PhoneToolbar label={p.editTools} tools={tools} />;
  })();
  // Phone: the picked clip's name, Delete and Done, over its lanes.
  const phoneHead =
    phone && !phonePanel && selected !== null && clipInfo ? (
      <PhoneClipHead
        title={t.clip.title(clipInfo.number, clipInfo.name)}
        meta={clipInfo.meta}
        onDelete={
          clipInfo.canDelete
            ? () => {
                remove(selected);
              }
            : undefined
        }
        onDone={() => setSelectedId(null)}
      />
    ) : undefined;

  return (
    <div
      className={styles.editor}
      style={
        {
          '--timeline-height': `${
            speedOpen
              ? Math.max(timelineHeight, Math.min(SPEED_PANEL_MIN, maxTimeline))
              : timelineHeight
          }px`,
        } as CSSProperties
      }
      data-mode={
        trim
          ? 'trim'
          : speedOpen
          ? 'speed'
          : cutIndex !== null
          ? 'transition'
          : selected === null
          ? 'project'
          : 'clip'
      }
      data-bin={binShown ? undefined : 'hidden'}
      data-phone={phone ? (phonePanel ? 'panel' : 'tools') : undefined}
      data-state={
        opening ? 'loading' : missing.length > 0 ? 'missing' : undefined
      }
    >
      <EditorTopBar
        title={open.title}
        aspect={aspect}
        lengthText={lengthText}
        settingsOpen={phone ? narrowSettings && selected === null : sizeAsk > 0}
        onSettings={() => {
          setSelectedId(null);
          setSizeAsk(n => n + 1);
          if (phone) setNarrowSettings(true);
        }}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={actions.undo}
        onRedo={actions.redo}
        undoLabel={t.menus.undo(stepText(undoStep))}
        redoLabel={t.menus.redo(stepText(redoStep))}
        onClose={requestClose}
        canExport={exportable()}
        exportNote={
          loadingCount > 0
            ? t.adding.waiting(loadingCount)
            : notInEdit > 0
            ? t.exportPending
            : undefined
        }
        exportHidden={trim !== null || speedOpen || tool !== null}
        onExport={actions.export}
      />
      {binShown ? (
        <ClipBin sources={binSources} onAdd={addVideos.open ?? undefined} />
      ) : null}
      <Viewer
        host={host}
        aspect={aspect}
        player={player}
        canPlay={canPlay}
        totalSec={totalSec}
        element={viewerElement}
        overlay={overlay}
        speedAt={speedOpen ? speedAtSec : undefined}
        texts={viewed?.overlays}
        pan={(() => {
          // The selected Fill clip, when the paused picture shows it.
          if (!selectedClip || selected === null || tool || trim) return null;
          if (selectedClip.fit !== 'fill') return null;
          const at = player.position;
          if (at < (cuts[selected] ?? 0) || at >= (cuts[selected + 1] ?? 0)) {
            return null;
          }
          const sig = signals.find(x => x.uri === selectedClip.uri);
          if (!sig || sig.width <= 0 || sig.height <= 0) return null;
          const up = uprightSize(
            sig.width,
            sig.height,
            (sig.rotation ?? 0) + (selectedClip.rotation ?? 0),
          );
          const index = selected;
          return (
            <FramePan
              focus={selectedClip.focus ?? { x: 0.5, y: 0.5 }}
              sourceRatio={up.width / up.height}
              frameRatio={aspectRatio(aspect)}
              onFocus={f => clipCommands.setFit(index, 'fill', f)}
            />
          );
        })()}
        textEdit={(() => {
          if (tool?.kind !== 'text') return undefined;
          const o = tool.overlays.find(x => x.id === tool.textId);
          const at = player.position;
          if (!o || at < o.startSec || at >= o.endSec) return undefined;
          return {
            text: o,
            onMove: (x: number, y: number) =>
              editTexts({
                overlays: updateText(tool.overlays, o.id, { x, y }),
              }),
          };
        })()}
        stage={
          cutA && cutIndex !== null ? (
            <TransitionStage
              aspect={aspect}
              from={cutIndex + 1}
              aStill={cutSrcs[1]}
              bStill={cutSrcs[2]}
              frames={previewFrames}
              type={cutType}
              durationSec={cutA.transitionOut?.durationSec ?? 0}
              playing={cutPlaying}
            />
          ) : trim && trimSource ? (
            <TrimStage
              uri={trim.uri}
              aspect={aspect}
              fill={(trimClip ?? trimSource).fit === 'fill'}
              focus={(trimClip ?? trimSource).focus}
              span={
                trimClip ?? trim.spares.find(sp => sp.id === trim.id) ?? null
              }
              scrubSec={trimScrub}
              playing={trimPlaying}
              startSec={trimFrom}
              onTime={sec => setTrimHead(Math.round(sec * 10) / 10)}
            />
          ) : undefined
        }
        transport={
          cutIndex !== null
            ? { playing: cutPlaying, toggle: () => setCutPlaying(p => !p) }
            : trim
            ? {
                playing: trimPlaying,
                toggle: toggleTrim,
              }
            : undefined
        }
      />
      <aside
        className={styles.inspector}
        aria-label={selectedClip ? t.clip.tools : t.settings.title}
      >
        {tool?.kind === 'look' && toolClip ? (
          withTabs(
            <LookPanel
              bare={inTabs}
              section={inTabs ? lookSection : undefined}
              subtitle={
                tool.all
                  ? t.look.allSubtitle(tool.clips.length)
                  : t.look.subtitle(toolIndex + 1, nameOf(toolClip.uri))
              }
              look={lookOf(toolClip)}
              stills={
                swatches.key === `${swatchUri}|${swatchSec}`
                  ? swatches.stills
                  : {}
              }
              allClips={tool.all}
              clipCount={tool.clips.length}
              onFilter={id => changeLook({ filterId: id || undefined })}
              onStrength={v => changeLook({ filterIntensity: v })}
              onAdjust={(key, v) =>
                changeLook({ adjust: { ...lookOf(toolClip).adjust, [key]: v } })
              }
              onAllClips={all => setTool({ ...tool, all })}
              onReset={() =>
                editClips(d => resetLook(d.clips, d.all ? 'all' : toolIndex))
              }
              onCancel={() => setTool(null)}
              onDone={keepTool}
            />,
          )
        ) : tool?.kind === 'effects' && toolClip ? (
          withTabs(
            <EffectsPanel
              bare={inTabs}
              subtitle={t.effects.subtitle(toolIndex + 1, nameOf(toolClip.uri))}
              // Freeze hold in beats of the control (0.5 s on the 0.1 s grid).
              effects={(toolClip.effects ?? []).map(e =>
                e.type === 'freeze'
                  ? { ...e, beats: Math.max(1, Math.round(e.beats / perBeat)) }
                  : e,
              )}
              freezeAllowed={
                (toolClip.speed ?? 1) === 1 &&
                (toolClip.speedRamp?.length ?? 0) <= 1
              }
              onToggle={type => {
                const start = clipStarts(tool.clips)[toolIndex] ?? 0;
                const now = player.now();
                const park = effectPark.current;
                const beat =
                  park && Math.abs(now - park.sec) < 0.02
                    ? park.beat
                    : Math.floor(
                        Math.max(0, now - start) / beatSecOf(grid) + 1e-6,
                      );
                const next = relayout(
                  toggleEffect(
                    tool.clips,
                    toolIndex,
                    type,
                    beat,
                    newEffectBeats(type, grid),
                  ),
                  grid,
                );
                setTool({ ...tool, clips: next });
                const added = effectOf(next[toolIndex], type);
                if (added?.startSec !== undefined) {
                  const sec = start + Math.max(0, added.startSec - 0.3);
                  player.seek(sec);
                  effectPark.current = { sec, beat: added.startBeat };
                }
              }}
              onStrength={(type, v) =>
                editClips(d =>
                  updateEffect(d.clips, toolIndex, type, { strength: v }),
                )
              }
              onHold={beats =>
                editClips(d =>
                  relayout(
                    updateEffect(d.clips, toolIndex, 'freeze', {
                      beats: beats * perBeat,
                    }),
                    grid,
                  ),
                )
              }
              clipCount={tool.clips.length}
              countOf={type => clipsWithEffect(tool.clips, type)}
              onApplyAll={type =>
                editClips(d =>
                  relayout(applyEffectToAll(d.clips, toolIndex, type), grid),
                )
              }
              onRemoveAll={type =>
                editClips(d =>
                  relayout(removeEffectFromAll(d.clips, type), grid),
                )
              }
              onCancel={() => setTool(null)}
              onDone={keepTool}
            />,
          )
        ) : tool?.kind === 'text' ? (
          <TextPanel
            texts={tool.overlays}
            selectedId={tool.textId}
            note={tool.note}
            onAdd={styleId => {
              const added = textAdded(tool.overlays, styleId);
              editTexts(
                added.note
                  ? { note: added.note }
                  : {
                      overlays: added.overlays,
                      textId: added.textId,
                      note: null,
                    },
              );
            }}
            onChange={patch => {
              if (tool.textId) {
                editTexts({
                  overlays: updateText(tool.overlays, tool.textId, patch),
                });
              }
            }}
            onStartHere={() => {
              if (tool.textId) {
                editTexts({
                  overlays: setTextEdge(
                    tool.overlays,
                    tool.textId,
                    'start',
                    player.now(),
                    totalSec,
                  ),
                });
              }
            }}
            onEndHere={() => {
              if (tool.textId) {
                editTexts({
                  overlays: setTextEdge(
                    tool.overlays,
                    tool.textId,
                    'end',
                    player.now(),
                    totalSec,
                  ),
                });
              }
            }}
            onRemove={() => {
              if (!tool.textId) return;
              const next = removeText(tool.overlays, tool.textId);
              editTexts({ overlays: next, textId: next[0]?.id ?? null });
            }}
            onNew={() => editTexts({ textId: null, note: null })}
            onCancel={() => setTool(null)}
            onDone={keepTool}
          />
        ) : speedOpen && speed && speedSource ? (
          <SpeedPanel
            clipNumber={speedIndex + 1}
            name={nameOf(speedSource.uri)}
            spanSec={speedSpan}
            mode={speed.mode}
            one={speed.one}
            point={
              speed.mode === 'ramp' && selectedPoint
                ? {
                    number: pointAt + 1,
                    speed: selectedPoint.speed,
                    sec: rampTimeAt(shownPoints, afterSpan, selectedPoint.t),
                    end: pointAt === 0 || pointAt === shownPoints.length - 1,
                  }
                : null
            }
            playsText={speedPlays}
            stretched={
              beatSec !== null && Math.abs(afterSpan - speedSpan) > 0.01
            }
            snap={
              speedPlugin && speed.mode === 'ramp' && beatSec
                ? speed.snap
                : null
            }
            onMode={m => {
              changeSpeed({ mode: m });
              if (m === 'ramp') setSpeedPoint(firstPoint(speed.points));
            }}
            onOne={s => changeSpeed({ one: s })}
            onRemove={removeSpeedPoint}
            onSnap={on =>
              changeSpeed({
                snap: on,
                ...(on && speedPlugin && beatSec
                  ? {
                      points: speedPlugin.snapToBeats(
                        speed.points,
                        speedSpan,
                        beatSec,
                      ),
                    }
                  : {}),
              })
            }
            onCancel={closeSpeed}
            onApply={applySpeed}
          />
        ) : cutIndex !== null && cutA ? (
          withTabs(
            <TransitionPanel
              key={cutA.id}
              from={cutIndex + 1}
              type={cutType}
              beats={cutBeats}
              durationText={t.transition.lengthText(
                cutBeats,
                (
                  cutA.transitionOut?.durationSec ??
                  cutBeats * perBeat * gridBeatSec
                ).toFixed(2),
              )}
              beatSec={gridBeatSec * perBeat}
              frames={previewFrames}
              fallback={cutSrcs[1]}
              canPrev={cutIndex > 0}
              canNext={cutIndex < clips.length - 2}
              busy={matching}
              centred={transitionPlugin ? cutAlign !== 'end' : null}
              onPrev={() => openCut(cutIndex - 1)}
              onNext={() => openCut(cutIndex + 1)}
              onType={chooseTransition}
              onBeats={b => setCut(cutType, b)}
              onApplyAll={() => {
                const tr = cutA.transitionOut ?? {
                  type: 'cut' as const,
                  beats: 0,
                };
                editClips(d => setAllTransitions(d.clips, grid, tr));
                showToast(t.transition.appliedAll(t.transition.names[tr.type]));
              }}
              onCancel={() => setTool(null)}
              onDone={keepTool}
              onCentred={on =>
                setCut(cutType, cutBeats, transitionPlugin?.alignFor(on))
              }
            />,
          )
        ) : trim ? (
          <TrimPanel
            title={trimTitle}
            onBeat={onBeat}
            answer={trim.answer}
            onUseBest={() => {
              if (trim.best && trimIndex >= 0) {
                setTrimClips(
                  setClipRange(trim.clips, grid, trimIndex, trim.best),
                  trim.id,
                );
              }
            }}
            onKeepMine={() => setTrim({ ...trim, best: null, answer: null })}
            onCancel={() => setTrim(null)}
            onDone={doneTrim}
          />
        ) : selectedClip && clipInfo ? (
          withTabs(null)
        ) : timeline ? (
          <ProjectPanel
            sizeAsk={sizeAsk}
            onClose={() => setNarrowSettings(false)}
            settings={{
              aspect,
              length: target,
              snap: timeline.snapToBeat !== false,
              preset,
              long,
              canRemake: missing.length === 0,
              height: exportHeight,
              heights: limits.uhd ? [720, 1080, 2160] : [720, 1080],
              fps: exportFps,
              clipsFps: clipsFrameRate(clips, {}, limits.fhd60),
              can60: limits.fhd60,
              trackId: timeline.music.trackId,
              musicOn: !timeline.music.off,
              mode: editingMode,
              musicMuted: timeline.music.muted === true,
              clipSound: timeline.keepOriginalAudio,
              duck: timeline.music.duck === true,
              binShown,
            }}
            onMuteMusic={m => commands.muteMusic(m)}
            onRemoveMusic={() => commands.removeMusic()}
            onClipSound={on =>
              history
                .getState()
                .change(
                  () => edit.getState().setKeepOriginalAudio(on),
                  '',
                  stepTime(),
                  { action: 'clipSound' },
                )
            }
            onDuck={on =>
              history
                .getState()
                .change(() => edit.getState().setDuck(on), '', stepTime(), {
                  action: 'duck',
                })
            }
            onZoomOut={() => timelineControls.current?.zoomOut()}
            onZoomIn={() => timelineControls.current?.zoomIn()}
            onFit={() => timelineControls.current?.fit()}
            onClipsPanel={toggleBin}
            onPickMusic={() => setMusicUi({ kind: 'picker' })}
            onMode={m => services.editingMode.getState().setMode(m)}
            onFilters={() => openClipTool('look', null)}
            onText={openText}
            onType={mode => afterRemake(commands.chooseType(mode))}
            onHeight={h => services.exportPrefs.getState().setHeight(h)}
            onFps={f => services.exportPrefs.getState().setFps(f)}
            onAspect={a => commands.chooseShape(a)}
            onLength={sec => afterRemake(commands.chooseLength(sec))}
            onSnap={on => commands.chooseSnap(on)}
            onStyle={p => afterRemake(commands.chooseStyle(p))}
          />
        ) : null}
      </aside>
      <ResizeHandle
        height={Math.min(timelineHeight, maxTimeline)}
        min={TIMELINE_MIN}
        max={maxTimeline}
        onChange={changeHeight}
      />
      {laneTimeline ? (
        <TimelineView
          // Phone: a panel in the dock takes the timeline's room (Trim and
          // Speed keep it: their strip and curve are there).
          hidden={phone && phonePanel && !speedOpen && trim === null}
          head={phoneHead}
          // The Effects / Transition draft shows on the lane as you go.
          timeline={
            (tool?.kind === 'effects' || tool?.kind === 'transition') && viewed
              ? viewed
              : laneTimeline
          }
          totalSec={totalSec}
          player={player}
          clips={clipViews}
          waveform={waveform}
          trackName={trackName}
          bpm={track.bpm}
          beatSecs={onBeat ? beatSecs : undefined}
          loading={opening}
          long={long}
          onSnap={on => commands.chooseSnap(on)}
          onClipSound={on =>
            history
              .getState()
              .change(
                () => edit.getState().setKeepOriginalAudio(on),
                '',
                Date.now(),
                { action: 'clipSound' },
              )
          }
          onMuteMusic={m => commands.muteMusic(m)}
          onPickMusic={() => setMusicUi({ kind: 'picker' })}
          onMusicMenu={at => setMusicUi({ kind: 'menu', at })}
          onAddClips={makingView ? undefined : addVideos.open ?? undefined}
          addClipsKey={shortcutLabel(shortcutOf('addClips'))}
          onTransition={() => {
            // The cut nearest the playhead.
            const now = player.now();
            let best = 0;
            for (let i = 1; i < clips.length - 1; i++) {
              if (
                Math.abs(cuts[i + 1] - now) < Math.abs(cuts[best + 1] - now)
              ) {
                best = i;
              }
            }
            openCut(best);
          }}
          onAddText={addTextHere}
          texts={tool?.kind === 'text' ? tool.overlays : undefined}
          selectedText={tool?.kind === 'text' ? tool.textId : null}
          onTextSelect={textId => {
            // Show it (paused, fully in) so it can be moved on the picture.
            const o = (
              tool?.kind === 'text' ? tool.overlays : timeline?.overlays ?? []
            ).find(x => x.id === textId);
            if (o) player.seek(textShowSec(o));
            if (tool?.kind === 'text') editTexts({ textId });
            else {
              player.pause();
              setTool({
                kind: 'text',
                overlays: timeline?.overlays ?? [],
                textId,
                note: null,
              });
            }
          }}
          onTextDrag={(textId, mode, delta, done) => {
            const base =
              textDragBase.current ??
              (tool?.kind === 'text'
                ? tool.overlays
                : timeline?.overlays ?? []);
            textDragBase.current = done ? null : base;
            const overlays = dragTextTime(
              base,
              textId,
              mode,
              delta,
              totalSec,
              onBeat ? grid : undefined,
            );
            if (tool?.kind === 'text') editTexts({ overlays, textId });
            else {
              player.pause();
              setTool({ kind: 'text', overlays, textId, note: null });
            }
          }}
          pending={blocks}
          // The edit's length still changes: zoom waits for every video.
          zoomLocked={makingView || notInEdit > 0}
          nameOf={nameOf}
          onRetryPending={pid => {
            if (pid.startsWith(INCOMING)) {
              services.incoming.getState().retry(pid.slice(INCOMING.length));
              return;
            }
            if (addVideos.retry(pid)) return; // its download failed
            adder.retryPending(pid).then(
              ok => {
                if (ok) showToast(t.adding.added(1));
              },
              () => undefined,
            );
          }}
          onRemovePending={pid =>
            pid.startsWith(INCOMING)
              ? services.incoming.getState().remove(pid.slice(INCOMING.length))
              : services.pending.getState().remove(pid)
          }
          selected={selected}
          onSelect={select}
          onMove={move}
          onMenu={(index, at) => {
            select(index);
            setMenu({ index, at });
          }}
          onAddPart={addPart}
          controls={timelineControls}
          selectedCut={cutIndex}
          onCut={openCut}
          bodyOnly={speedOpen || trim !== null}
          body={
            speedOpen && speed ? (
              <SpeedCurve
                clipNumber={speedIndex + 1}
                mode={speed.mode}
                points={speed.points}
                one={speed.one}
                selected={pointAt}
                beats={beatFractions(shownPoints, afterSpan, beatSec)}
                stills={speedStillRequests.map(r => speedStills.srcOf(r))}
                shapes={speedPlugin?.presets ?? null}
                shape={speed.preset}
                pointSec={u => rampTimeAt(shownPoints, afterSpan, u)}
                onShape={shape => {
                  const p = speedPlugin?.presets.find(x => x.id === shape);
                  if (!p) {
                    changeSpeed({ preset: CUSTOM });
                    return;
                  }
                  changeSpeed({ points: snapped(p.points), preset: shape });
                  setSpeedPoint(firstPoint(p.points));
                }}
                onSelect={setSpeedPoint}
                onChange={(points, done) =>
                  changeSpeed({
                    points: done ? snapped(points) : points,
                    preset: CUSTOM,
                  })
                }
                onAdd={u => {
                  const r = addPoint(speed.points, u);
                  if (r === 'full') showToast(t.speed.full);
                  else if (r === 'near') {
                    const near = pointNear(speed.points, u, MIN_GAP);
                    if (near !== null) setSpeedPoint(near);
                  } else {
                    changeSpeed({ points: r.points, preset: CUSTOM });
                    setSpeedPoint(r.selected);
                  }
                }}
              />
            ) : trim ? (
              <TrimStrip
                title={trimTitle}
                sourceSec={trimSourceSec}
                boxes={trim.clips.flatMap((c, i) =>
                  c.uri === trim.uri
                    ? [
                        {
                          id: c.id,
                          n: i + 1,
                          inSec: c.inSec,
                          outSec: c.outSec,
                          user: c.origin === 'user',
                        },
                      ]
                    : [],
                )}
                spares={trim.spares}
                selectedId={trim.id}
                bounds={
                  trimClip
                    ? trimBounds(trim.clips, trimIndex, trimSourceSec)
                    : { lo: 0, hi: trimSourceSec }
                }
                stepSec={beatSecOf(grid) * (trimClip ? speedOf(trimClip) : 1)}
                beats={onBeat}
                best={trim.best}
                stills={trimStillRequests.map(r => trimStills.srcOf(r))}
                onSelect={pickId =>
                  setTrim({ ...trim, id: pickId, best: null, answer: null })
                }
                onSpan={(spanId, span) => {
                  const i = trim.clips.findIndex(c => c.id === spanId);
                  if (i >= 0) {
                    setTrimClips(
                      setClipRange(trim.clips, grid, i, span),
                      spanId,
                    );
                  }
                }}
                onDelete={deleteTrimPart}
                onAdd={addTrimSpare}
                onAddAt={addTrimPartAt}
                onAllBest={() => {
                  const at = clips.findIndex(c => c.id === trim.id);
                  setTrim(null);
                  openBestParts(at >= 0 ? at : null);
                }}
                onFind={findBest}
                onScrub={setTrimScrub}
                headSec={trimHead}
                onSeek={sec => {
                  setTrimPlaying(false);
                  setTrimScrub(sec);
                  setTrimFrom(sec);
                  setTrimHead(sec);
                }}
                onDragging={on => {
                  if (on) {
                    // Moving a part's edges: Play loops that part again.
                    setTrimFrom(null);
                    setTrimHead(null);
                    trimResume.current = trimPlaying;
                    setTrimPlaying(false);
                  } else if (trimResume.current) {
                    trimResume.current = false;
                    setTrimScrub(null);
                    setTrimPlaying(true);
                  }
                }}
              />
            ) : undefined
          }
        />
      ) : (
        <div className={styles.timelineSkeleton} />
      )}
      {phoneTools}
      {menu && clips[menu.index] ? (
        <Menu
          label={t.clip.menu(menu.index + 1, nameOf(clips[menu.index].uri))}
          title={t.clip.menu(menu.index + 1, nameOf(clips[menu.index].uri))}
          at={menu.at}
          onClose={() => setMenu(null)}
          items={[
            {
              id: 'trim',
              label: t.clip.trim,
              icon: 'trim',
              shortcut: shortcutLabel(shortcutOf('trim')),
              onSelect: () => openTrim(menu.index, false),
            },
            {
              id: 'split',
              label: t.clip.splitAtPlayhead,
              icon: 'split',
              shortcut: shortcutLabel(shortcutOf('split')),
              onSelect: split,
            },
            {
              id: 'parts',
              label: t.parts.menu,
              icon: 'swap',
              onSelect: () => openBestParts(menu.index),
            },
            {
              id: 'speed',
              label: t.clip.speedMenu,
              icon: 'gauge',
              onSelect: () => openSpeed(menu.index),
            },
            {
              id: 'filter',
              label: t.clip.filterMenu,
              icon: 'filter',
              disabled: true,
              onSelect: () => undefined,
            },
            {
              id: 'duplicate',
              label: t.clip.duplicate,
              icon: 'copy',
              shortcut: shortcutLabel(shortcutOf('duplicate')),
              separated: true,
              onSelect: () => duplicate(menu.index),
            },
            {
              id: 'delete',
              label: t.clip.delete,
              icon: 'trash',
              shortcut: shortcutLabel(shortcutOf('delete')),
              danger: true,
              onSelect: () => remove(menu.index),
            },
          ]}
        />
      ) : null}
      {musicUi?.kind === 'menu' && timeline ? (
        <Menu
          label={t.timeline.musicMenu}
          title={t.timeline.musicMenu}
          at={musicUi.at}
          onClose={() => setMusicUi(null)}
          items={[
            {
              id: 'change',
              label: t.timeline.changeMusic,
              icon: 'music',
              onSelect: () => setMusicUi({ kind: 'picker' }),
            },
            {
              id: 'mute',
              label: timeline.music.muted ? t.timeline.unmute : t.timeline.mute,
              icon: timeline.music.muted ? 'volume' : 'mute',
              disabled: timeline.music.off === true,
              onSelect: () => commands.muteMusic(!timeline.music.muted),
            },
            {
              id: 'remove',
              label: t.timeline.removeMusic,
              icon: 'trash',
              danger: true,
              separated: true,
              disabled: timeline.music.off === true,
              onSelect: () => commands.removeMusic(),
            },
          ]}
        />
      ) : null}
      {musicUi?.kind === 'picker' && timeline ? (
        <MusicPicker
          trackId={timeline.music.off ? null : timeline.music.trackId}
          onTrack={id => commands.chooseTrack(id)}
          onClose={() => setMusicUi(null)}
        />
      ) : null}
      {dialog === 'keys' ? (
        <ShortcutsDialog onClose={() => setDialog(null)} />
      ) : null}
      {exporting && timeline ? (
        <ExportDialog
          title={open.title}
          timeline={timeline}
          signals={signals}
          height={exportHeight}
          fps={
            exportFps === 'clips'
              ? clipsFrameRate(timeline.clips, {}, limits.fhd60)
              : exportFps
          }
          onClose={() => setExporting(false)}
          onDone={() => close({ reason: 'exported' })}
        />
      ) : null}
      {toast}
    </div>
  );
}

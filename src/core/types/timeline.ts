/** Why a moment was picked — shown as chips in the editor (§3.2, §9.5). */
export type Reason =
  | 'loud'
  | 'cheer_peak'
  | 'motion'
  | 'motion_spike'
  | 'faces'
  | 'smiles'
  | 'sharp'
  | 'scenic';

/** Style presets (§9.4). */
export type PresetId = 'action' | 'people' | 'scenic';

export type TargetDurationSec = 15 | 30 | 60;

/** One clip of the edit: a trimmed piece of a source video (§7). */
export type ClipOrigin = 'auto' | 'user';

export type TimelineClip = {
  id: string;
  uri: string;
  /** In/out points in the SOURCE video, seconds. out − in = clip length. */
  inSec: number;
  outSec: number;
  /** For "Why Stellar picked it". */
  reasons: Reason[];
  score: number;
  /** Most faces in the moment, for the "N faces" chip. */
  faceCount?: number;
  /** Length in beats of the music (editor trims ± whole beats). */
  beatCount?: number;
  /** Length of the source video, so edits stay inside it. */
  sourceDurationSec?: number;
  /**
   * Who chose this moment: the auto-edit ('auto', default) or the user in the
   * Editor ('user': trimmed, swapped or added). UI only; native ignores it.
   */
  origin?: ClipOrigin;

  // ── Timeline v2 (§14b Phase 9). All optional; leaving one out means its
  // default, which is exactly how v1 rendered. Native rejects non-default
  // values until the phase that implements them (noted on each field).

  /** 'photo' = a still shown for out − in seconds (Phase 13). Default 'video'. */
  kind?: ClipKind;
  /** Playback speed, 0.1–4 (Phase 14). Default 1. Ignored when `speedRamp` is set. */
  speed?: number;
  /**
   * A speed curve over the clip (Phase 14, Speed ramp screen): points at
   * fractions of its source range, first at 0 and last at 1, speed 0.1–4,
   * eased between them (engine/speed). Native gets it as steps.
   */
  speedRamp?: RampPoint[];
  /**
   * What native plays for a ramp: source pieces and their speeds, made from
   * `speedRamp` at the native boundary (engine/native `forNative`). Never
   * saved.
   */
  speedSteps?: SpeedStep[];
  /** Extra clockwise rotation on top of the file's own (Phase 14). Default 0. */
  rotation?: Rotation;
  /** Mirrored left–right / top–bottom (Phase 14). Default off. */
  flipH?: boolean;
  flipV?: boolean;
  /** The clip's own sound level, 0 (muted) – 2 (Phase 14). Default 1. */
  volume?: number;
  /** Part of the source frame to show, 0–1 of width/height (Phase 14 crop tool). Default: whole frame. */
  crop?: CropRect;
  /**
   * How the clip meets the output frame (Phase 13): 'fit' shows all of it
   * (letterbox / pillarbox), 'fill' fills the frame and cuts off the rest.
   * Default 'fit' (how 16:9 always rendered).
   */
  fit?: ClipFit;
  /**
   * With 'fill': the point of the upright source frame to keep in the
   * middle, 0–1 (native keeps the frame filled). Default the centre.
   */
  focus?: Focus;
  /** Our LUT filter id (Phase 11, src/looks/filters.ts). Default none. */
  filterId?: string;
  /** Strength of the filter, 0–1 (Phase 11). Default 1. */
  filterIntensity?: number;
  /** Color adjustments (Phase 11). Default all 0. */
  adjust?: Adjustments;
  /** Transition into the next clip (Phase 10). Default a hard cut. */
  transitionOut?: Transition;
  /** Short effects on this clip, placed by the user (owner's Effects design, 2026-11-24). */
  effects?: ClipEffect[];
};

/** The six effects of the Effects screen. */
export type EffectType =
  | 'zoomPunch'
  | 'grain'
  | 'lightLeak'
  | 'glow'
  | 'rgbSplit'
  | 'freeze';
/**
 * One effect on a clip: from [startBeat] beats after the clip starts, for
 * [beats] beats, at [strength] 0–1. `startSec` / `durationSec` (edit
 * seconds from the clip's start) are what native renders, worked out from
 * the beats by the engine (`relayout`) like a transition's.
 */
export type ClipEffect = {
  type: EffectType;
  startBeat: number;
  beats: number;
  strength: number;
  startSec?: number;
  durationSec?: number;
};

export type ClipKind = 'video' | 'photo';
export type ClipFit = 'fit' | 'fill';
export type Focus = { x: number; y: number };
export type Rotation = 0 | 90 | 180 | 270;

/** Normalized rectangle: x, y = top-left; w, h = size; all 0–1. */
export type CropRect = { x: number; y: number; w: number; h: number };

/** Each −1…1, 0 = unchanged; vignette, sharpen, fade and grain 0…1. */
export type Adjustments = {
  exposure?: number;
  contrast?: number;
  saturation?: number;
  warmth?: number;
  highlights?: number;
  shadows?: number;
  vignette?: number;
  sharpen?: number;
  /** Owner's Look design (2026-11-24): lifts the blacks. */
  fade?: number;
  /** Film grain, a new pattern every frame. */
  grain?: number;
};
export type AdjustmentKey = keyof Adjustments;

export type TransitionType =
  | 'cut'
  | 'crossfade'
  | 'dip'
  | 'zoom'
  | 'slide'
  // Owner's Transition design (2026-11-24):
  | 'whip'
  | 'blur'
  | 'luma'
  /** A hard cut into the frame of the next clip that best matches (native `matchFrame`). */
  | 'match';
/** Where a transition sits on its cut: its middle (default) or its end on the beat. */
export type TransitionAlign = 'centre' | 'end';
/**
 * On the cut, which stays on its beat. Length in beats keeps it on the
 * music grid; `durationSec` is what native renders, worked out from the
 * beats by the engine (`relayout`) whenever the clips or the music change.
 * `align: 'end'` (the add-on's "Centre on the beat" off) makes it end on
 * the beat; native moves the picture switch to match (TransitionTiming).
 */
export type Transition = {
  type: TransitionType;
  beats: number;
  durationSec?: number;
  align?: TransitionAlign;
};

/** One piece of a ramped clip as native plays it: source seconds and speed. */
export type SpeedStep = { fromSec: number; toSec: number; speed: number };

/** One point of a speed ramp: where in the clip (0–1 of its source range) and how fast. */
export type RampPoint = { t: number; speed: number };

export type Aspect = '16:9' | '9:16' | '1:1' | '4:5';

/** Text on top of the edit (Phase 12). Times are on the edit, seconds. */
export type TextOverlay = {
  id: string;
  kind: 'text';
  /** What it says; line breaks allowed (≤ MAX_TEXT_CHARS, engine/text.ts). */
  text: string;
  startSec: number;
  endSec: number;
  /** Centre of the text, 0–1 of the output frame (native keeps it inside). */
  x: number;
  y: number;
  /** One of the title styles (src/text/styles.ts). */
  styleId: string;
  /** '#RRGGBB'; default the style's. Text colour, or the band for "tag". */
  color?: string;
  /** Size multiplier, 0.5–2; default 1. */
  size?: number;
  /** Line alignment inside the text block; default the style's. */
  align?: TextAlign;
  /** How it comes in and goes (a quick preset); default the style's own. */
  animation?: TextMotion;
  /** Circle style settings (engine/textLayout.ts `circleLayout`); x, y are its centre. */
  circle?: CircleText;
  /** Stack style settings (engine/textLayout.ts `stackLayout`). */
  stack?: StackText;
  /** Wave style: height and length of the wave, em of the font size. */
  wave?: { amplitude?: number; wavelength?: number };
  /** Spiral style: outer radius (0–1 of the short side) and turns; x, y are its centre. */
  spiral?: { radius?: number; turns?: number };
  /** Steps style: how far each word steps right of the one above, em. */
  steps?: { shift?: number };
  /** Split style: the big word across the middle (index, −1 none; absent = the longest). */
  split?: { bigWord?: number };
};
/** Words on a ring. Absent fields take the defaults in engine/textLayout.ts. */
export type CircleText = {
  /** Ring radius, 0–1 of the frame's short side (default 0.28). */
  radius?: number;
  /** Arc the words may fill, degrees, 90–360; 360 = a full ring (default 270). */
  span?: number;
  /** true: along the bottom, reading left to right (default: along the top). */
  bottom?: boolean;
  /** false hides the thin arc in the text colour (default shown). */
  accent?: boolean;
  /** The word drawn big: its index, −1 for none; absent = the longest. */
  bigWord?: number;
};
/** Lines of words, each with its own size. */
export type StackText = {
  /** Size per line, times the style size; 0 or absent = auto (short lines big). */
  sizes?: number[];
};
export type TextAlign = 'left' | 'center' | 'right';
/** Quick text animations (engine/text.ts `textMotionAt`). */
export type TextMotion =
  | 'none'
  | 'fade'
  | 'pop'
  | 'slideUp'
  | 'typewriter'
  | 'bounce'
  | 'zoom'
  // Per letter (engine/text.ts `letterPoseAt`), owner 2026-12-02.
  | 'twist'
  | 'flipUp'
  | 'wave'
  | 'spiral'
  | 'depthPop'
  | 'blurIn'
  | 'swing'
  // Circle style only (engine/textLayout.ts), owner 2026-12-02.
  | 'spin'
  | 'flyPath'
  | 'drawOn'
  // Stack style only (popWord: Split too).
  | 'slam'
  | 'popWord'
  | 'slideAlt'
  // Wave, Spiral (with spin), Steps, Split styles.
  | 'ripple'
  | 'riseIn'
  | 'unwind'
  | 'stepIn'
  | 'drop'
  | 'slideApart'
  // Reel intros (owner 2026-12-03): by word (`letterPoseAt` with its word),
  // by letter, or the whole block. Timed from the text's start, never the beat.
  | 'slamWord'
  | 'splitSlide'
  | 'stack'
  | 'maskUp'
  | 'countUp'
  | 'trackIn'
  | 'punch'
  | 'typeCursor'
  | 'underline';
/** Animations of the layout styles only (engine/textLayout.ts). */
export type LayoutTextMotion =
  | 'spin'
  | 'flyPath'
  | 'drawOn'
  | 'slam'
  | 'popWord'
  | 'slideAlt'
  | 'ripple'
  | 'riseIn'
  | 'unwind'
  | 'stepIn'
  | 'drop'
  | 'slideApart';
/** Animations every plain style offers (`TEXT_MOTIONS`). */
export type PlainTextMotion = Exclude<TextMotion, LayoutTextMotion>;
export type Overlay = TextOverlay;

export const TIMELINE_VERSION = 2;

/** Defaults for the v2 fields: the way v1 sounded and looked. */
export const TIMELINE_DEFAULTS = {
  aspect: '16:9' as Aspect,
  musicGainDb: 0,
  originalGainDb: -14,
} as const;

/**
 * The JS ↔ native render contract (§4 rule 3, §7). Native renders exactly
 * this: clips back to back, music from `startSec`, fade at the end.
 * Saved v1 timelines are upgraded on load (`engine/upgradeTimeline.ts`).
 */
export type Timeline = {
  version: 2;
  clips: TimelineClip[];
  music: {
    trackId: string;
    uri: string;
    startSec: number;
    /** Music level, dB (0 = as recorded). */
    gainDb: number;
    /** No music: the clips' own sound only (editor field; native gets no music). */
    off?: boolean;
    /** Muted: the track stays chosen but is silent (editor field; native gets `off`). */
    muted?: boolean;
    /** Duck the music under speech (editor field; see engine/duck.ts). */
    duck?: boolean;
    /**
     * Music gain over the edit (linear, times `gainDb`), straight lines
     * between points; before the first and after the last, their gains.
     * Filled from `duck` just before the player / exporter get the timeline.
     */
    envelope?: EnvelopePoint[];
  };
  /** What the user asked for; the real length is the sum of the clips. */
  targetDurationSec: TargetDurationSec;
  /** Keep each clip's own sound (mixed under the music). */
  keepOriginalAudio: boolean;
  /** Level of the clips' own sound under the music, dB (−14 by default). */
  originalGainDb: number;
  fadeOutSec: number;
  /** Output frame shape (Phase 13; only 16:9 renders until then). */
  aspect: Aspect;
  /** Theme the edit was styled with (Phase 15). null = preset only. */
  themeId: string | null;
  /** Text on top of the clips, drawn in list order (Phase 12). */
  overlays: Overlay[];

  // ── Editor-only fields (stripped before native, `timelineJson`) ──
  /** 'reel' (default): the auto highlight reel. 'long': whole clips, a YouTube-style edit. */
  mode?: EditMode;
  /** Cuts land on the music's beats (default true; long edits cut anywhere). */
  snapToBeat?: boolean;
  /** Chapter markers on the edit, for a YouTube chapter list. */
  markers?: ChapterMarker[];
  /**
   * Footage the user deleted from the edit: a re-edit (length, style,
   * music) never picks these source seconds again.
   */
  removed?: { uri: string; inSec: number; outSec: number }[];
  /**
   * Cover (Share, owner's design 2026-11-24): the frame at edit second
   * `sec` is the edit's picture on Home and, when `atStart`, is put at the
   * very start of the saved video for 0.1 s (most apps use the first frame
   * as the thumbnail). Absent = the first frame.
   */
  cover?: { sec: number; atStart: boolean };
  /**
   * Order of the picked videos in the edit (web Chosen clips): 'given' =
   * the order they were handed over (as picked, or dragged). Absent = by
   * filming date (§9.5.8), the phone's only order.
   */
  clipOrder?: 'given';
};

export type EditMode = 'reel' | 'long';

/**
 * How the moments of an edit are ordered (§9.5.8): 'date' = by filming
 * date (unknown dates last, in the order given), 'given' = in the order the
 * videos were handed over. Moments of one video follow their in-points.
 */
export type ClipOrder = 'date' | 'given';

/** A music gain point: edit seconds, linear gain (1 = unchanged). */
export type EnvelopePoint = { sec: number; gain: number };

/** A named point on the edit (seconds of edit time). */
export type ChapterMarker = { id: string; sec: number; name: string };

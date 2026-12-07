import type { Selection } from '../types/engine';
import type { Track } from '../types/music';
import type { ClipSignals } from '../types/signals';
import type {
  ClipOrder,
  PresetId,
  TargetDurationSec,
  Timeline,
  TimelineClip,
} from '../types/timeline';
import { TIMELINE_DEFAULTS, TIMELINE_VERSION } from '../types/timeline';
import { placeOnBeats } from './beats';
import { freeTrack } from './longEdit';
import { isPhotoUri } from './photos';
import { PRESETS } from './presets';
import { scoreClip } from './score';
import { selectMoments } from './select';

export const DEFAULT_FADE_OUT_SEC = 1.0;

export type BuildInput = {
  clips: readonly ClipSignals[];
  preset: PresetId;
  targetDurationSec: TargetDurationSec;
  track: Track;
  keepOriginalAudio?: boolean;
  /** Order of the videos in the edit (default by filming date). */
  order?: ClipOrder;
  /** False = cut anywhere in 0.1 s steps (Standard mode's first edit). Default true. */
  snapToBeat?: boolean;
  /** Source seconds the user deleted; never picked again. */
  removed?: readonly { uri: string; inSec: number; outSec: number }[];
};

export type BuildResult = {
  timeline: Timeline;
  /** Real length of the edit, seconds (may be shorter than the target). */
  durationSec: number;
  skipped: Selection['skipped'];
};

/**
 * The whole auto-edit (§9.1–9.6): score every clip with the preset, pick
 * moments, snap them to the beat and return the render contract. Pure and
 * fast enough to rerun on every length/style/music change (§9.7).
 */
export function buildTimeline(input: BuildInput): BuildResult {
  const preset = PRESETS[input.preset];
  const removed = input.removed ?? [];
  const kept = (w: {
    uri: string;
    startSec: number;
    endSec: number;
  }): boolean =>
    !removed.some(
      r => r.uri === w.uri && w.startSec < r.outSec && w.endSec > r.inSec,
    );
  const scored = input.clips.map(signals => ({
    signals,
    windows: scoreClip(signals, preset).filter(kept),
  }));
  const order = input.order ?? 'date';
  const selection = selectMoments(
    scored,
    preset,
    input.targetDurationSec,
    order,
  );
  const snap = input.snapToBeat !== false;
  const plan = placeOnBeats(
    selection.picks,
    snap ? input.track : freeTrack(input.track),
    selection.clipSec,
    selection.targetSec,
  );

  const clips: TimelineClip[] = plan.clips.map(c => ({
    id: `${c.pick.clipIndex}-${Math.round(c.inSec * 1000)}`,
    uri: c.pick.uri,
    inSec: round3(c.inSec),
    outSec: round3(c.outSec),
    reasons: c.pick.reasons,
    score: round3(c.pick.score),
    faceCount: c.pick.faceCount,
    beatCount: c.beatCount,
    sourceDurationSec: round3(c.pick.sourceDurationSec),
    ...(isPhotoUri(c.pick.uri) ? { kind: 'photo' as const } : {}),
  }));

  return {
    timeline: {
      version: TIMELINE_VERSION,
      ...(snap ? {} : { snapToBeat: false }),
      clips,
      music: {
        trackId: input.track.id,
        uri: input.track.audioUri,
        startSec: plan.musicStartSec,
        gainDb: TIMELINE_DEFAULTS.musicGainDb,
      },
      targetDurationSec: input.targetDurationSec,
      keepOriginalAudio: input.keepOriginalAudio ?? true,
      originalGainDb: TIMELINE_DEFAULTS.originalGainDb,
      fadeOutSec: DEFAULT_FADE_OUT_SEC,
      aspect: TIMELINE_DEFAULTS.aspect,
      themeId: null,
      overlays: [],
      ...(order === 'given' ? { clipOrder: 'given' as const } : {}),
    },
    durationSec: plan.durationSec,
    skipped: selection.skipped,
  };
}

/** Millisecond precision keeps the timeline JSON (and its hash) stable. */
const round3 = (x: number): number => Math.round(x * 1000) / 1000;

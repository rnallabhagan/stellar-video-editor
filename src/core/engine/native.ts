import type { ClipSignals } from '../types/signals';
import type { Timeline, TimelineClip } from '../types/timeline';
import { withDucking } from './duck';
import { rampSteps } from './speed';

/**
 * A ramped clip as native plays it: its ramp as source pieces with their
 * speeds (`speedSteps`), the curve itself left out. Other clips unchanged.
 */
export function withSpeedSteps(clip: TimelineClip): TimelineClip {
  const ramp = clip.speedRamp;
  if (!ramp || ramp.length < 2) return clip;
  const span = clip.outSec - clip.inSec;
  const rest: TimelineClip = { ...clip };
  delete rest.speedRamp;
  delete rest.speed;
  return {
    ...rest,
    speedSteps: rampSteps(ramp).map(st => ({
      fromSec: clip.inSec + st.from * span,
      toSec: clip.inSec + st.to * span,
      speed: st.speed,
    })),
  };
}

/** Muted music plays as no music (the clips' own sound at full level). */
function heard(timeline: Timeline): Timeline {
  if (!timeline.music.muted) return timeline;
  const music = { ...timeline.music, off: true };
  delete music.muted;
  return { ...timeline, music };
}

/**
 * The timeline handed to native (player, preview file, export): music
 * ducking worked out from the clips' sound, ramps as speed steps.
 */
export function forNative(
  timeline: Timeline,
  signals: readonly ClipSignals[],
): Timeline {
  const ducked = withDucking(heard(timeline), signals);
  if (!ducked.clips.some(c => c.speedRamp && c.speedRamp.length > 1)) {
    return ducked; // same object: the player doesn't reload for nothing
  }
  return {
    ...ducked,
    clips: ducked.clips.map(withSpeedSteps),
  };
}

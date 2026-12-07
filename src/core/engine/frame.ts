import type { ClipSignals } from '../types/signals';
import type { Aspect, CropRect, Focus, TimelineClip } from '../types/timeline';

/**
 * Output shapes and how each clip fills them (Phase 13). Pure; native
 * (CompositionBuilder on both platforms) does the same maths.
 */

export const ASPECTS: readonly Aspect[] = ['16:9', '9:16', '1:1', '4:5'];

export const CENTRE: Focus = { x: 0.5, y: 0.5 };

/** Width ÷ height. */
export function aspectRatio(aspect: Aspect): number {
  switch (aspect) {
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
    default:
      return 16 / 9;
  }
}

const even = (n: number): number => Math.round(n / 2) * 2;

/** Output frame for a quality: [shortSide] is 720 or 1080. */
export function outputSize(
  aspect: Aspect,
  shortSide: number,
): { width: number; height: number } {
  const r = aspectRatio(aspect);
  return r >= 1
    ? { width: even(shortSide * r), height: shortSide }
    : { width: shortSide, height: even(shortSide / r) };
}

/** The source frame the way it is shown (its rotation applied). */
export function uprightSize(
  width: number,
  height: number,
  rotation: number,
): { width: number; height: number } {
  return rotation % 180 === 0
    ? { width, height }
    : { width: height, height: width };
}

/**
 * A 0–1 point of a stored frame, in the frame turned [rotation] degrees
 * clockwise (y from the top). Same maths as Android/iOS `ClipFrame.upright`:
 * analysis gives motion and face centres in upright coordinates.
 */
export function uprightPoint(
  x: number,
  y: number,
  rotation: number,
): { x: number; y: number } {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: 1 - y, y: x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: y, y: 1 - x };
    default:
      return { x, y };
  }
}

/**
 * The part of the upright source a 'fill' clip shows, 0–1 of its width and
 * height: the output's shape, as big as fits, centred on [focus] as far as
 * the frame allows (the frame is never left partly empty).
 */
export function fillWindow(
  sourceWidth: number,
  sourceHeight: number,
  aspect: Aspect,
  focus: Focus = CENTRE,
): CropRect {
  const r = aspectRatio(aspect);
  const source = sourceWidth / sourceHeight;
  const w = source > r ? r / source : 1;
  const h = source > r ? 1 : source / r;
  const clamp = (c: number, size: number): number =>
    Math.min(1 - size / 2, Math.max(size / 2, c));
  return {
    x: clamp(focus.x, w) - w / 2,
    y: clamp(focus.y, h) - h / 2,
    w,
    h,
  };
}

/** [focus] moved so its fill window stays inside the frame. */
export function clampFocus(
  sourceWidth: number,
  sourceHeight: number,
  aspect: Aspect,
  focus: Focus,
): Focus {
  const win = fillWindow(sourceWidth, sourceHeight, aspect, focus);
  return { x: win.x + win.w / 2, y: win.y + win.h / 2 };
}

const inRange = (t: number, from: number, to: number): boolean =>
  t >= from && t <= to;

/**
 * Where to centre a 'fill' clip cut from [signals] over [inSec, outSec]:
 * the faces (weighted by size), else where the picture moves, else the
 * centre. Analyses older than ANALYZER_VERSION 5 have no positions.
 */
export function smartFocus(
  signals: ClipSignals | undefined,
  inSec: number,
  outSec: number,
): Focus {
  if (!signals) return CENTRE;
  const { faceX, faceY, faceTimes, faceArea } = signals;
  if (faceX && faceY) {
    let sum = 0;
    let x = 0;
    let y = 0;
    faceTimes.forEach((t, i) => {
      if (!inRange(t, inSec, outSec) || faceX[i] < 0) return;
      const weight = Math.max(faceArea[i] ?? 0, 0.001);
      sum += weight;
      x += faceX[i] * weight;
      y += faceY[i] * weight;
    });
    if (sum > 0) return { x: x / sum, y: y / sum };
  }
  const { motionX, motionY, frameTimes, motion } = signals;
  if (motionX && motionY) {
    let sum = 0;
    let x = 0;
    let y = 0;
    frameTimes.forEach((t, i) => {
      if (!inRange(t, inSec, outSec) || motionX[i] < 0) return;
      const weight = motion[i] ?? 0;
      if (weight <= 0) return;
      sum += weight;
      x += motionX[i] * weight;
      y += motionY[i] * weight;
    });
    if (sum > 0) return { x: x / sum, y: y / sum };
  }
  return CENTRE;
}

/**
 * The edit's clips for an output shape: every clip the user hasn't set
 * fills the frame (centred on [focusFor]) in every shape and both edit
 * types (owner 2026-12-03: "resize the clip to the project's shape"; QA
 * 2026-12-03: Best parts and Long video frame a clip the same way). A
 * fill is a cover crop, never a stretch. Clips set to Fit or Fill keep
 * their choice. [aspect] only names the shape the fill is for.
 */
export function clipsForAspect(
  clips: TimelineClip[],
  _aspect: Aspect,
  focusFor: (clip: TimelineClip) => Focus,
): TimelineClip[] {
  // The same array when nothing changes, so typing a text stays a
  // words-only change (engine/text onlyWordsChanged).
  if (clips.every(c => c.fit)) return clips;
  return clips.map(clip =>
    clip.fit ? clip : { ...clip, fit: 'fill', focus: focusFor(clip) },
  );
}

/** Clips within this of square count as neither tall nor wide. */
const SQUARE_ISH = 1.1;

/**
 * The shape most of the footage has: '9:16' when more clip time is
 * upright than wide, '16:9' when more is wide, null when neither leads
 * (no clips, all square-ish, or a tie). A new edit starts in it.
 */
export function aspectForClips(
  signals: readonly Pick<
    ClipSignals,
    'width' | 'height' | 'rotation' | 'durationSec'
  >[],
): '16:9' | '9:16' | null {
  let tall = 0;
  let wide = 0;
  for (const s of signals) {
    const { width, height } = uprightSize(s.width, s.height, s.rotation);
    if (!(width > 0 && height > 0)) continue;
    const time = Math.max(s.durationSec, 0);
    if (height > width * SQUARE_ISH) tall += time;
    else if (width > height * SQUARE_ISH) wide += time;
  }
  return tall > wide ? '9:16' : wide > tall ? '16:9' : null;
}

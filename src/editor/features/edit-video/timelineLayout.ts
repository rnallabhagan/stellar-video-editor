/*
 * The timeline's geometry (design 05 measurements): time runs left to
 * right at `pxPerSec`, 10–80 px a second, 34 to start; lanes start a
 * little in from the left edge. Pure, so scrubbing and zoom are testable.
 */

export const ZOOM = { min: 10, max: 80, start: 34 } as const;

/** Space before 0 s inside the lanes (so the first clip's edge is clear). */
export const LANE_INSET = 16;

/** Narrowest gap between two ruler labels, px. */
const MIN_LABEL_GAP = 56;
/** Ruler label steps, seconds. */
const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

export const clampZoom = (pxPerSec: number): number =>
  Math.min(ZOOM.max, Math.max(ZOOM.min, pxPerSec));

/** x of edit second [sec] inside the lanes. */
export const xOf = (sec: number, pxPerSec: number): number =>
  LANE_INSET + sec * pxPerSec;

/** Edit second at [x] inside the lanes, kept within the edit. */
export function secAt(x: number, pxPerSec: number, totalSec: number): number {
  const sec = (x - LANE_INSET) / pxPerSec;
  return Math.min(totalSec, Math.max(0, sec));
}

/** Seconds between ruler labels: the smallest step that leaves room for a label. */
export function rulerStep(pxPerSec: number): number {
  return (
    STEPS.find(step => step * pxPerSec >= MIN_LABEL_GAP) ??
    STEPS[STEPS.length - 1]
  );
}

/** "0s", "2s" … "58s", then "1:00", "1:30". */
export function rulerLabel(sec: number): string {
  if (sec < 60) return `${Number.isInteger(sec) ? sec : sec.toFixed(1)}s`;
  const whole = Math.round(sec);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Ruler labels from 0 to the end of the edit. */
export function rulerMarks(
  totalSec: number,
  pxPerSec: number,
): { sec: number; label: string }[] {
  const step = rulerStep(pxPerSec);
  const marks: { sec: number; label: string }[] = [];
  for (let i = 0; i * step <= totalSec + 1e-6; i++) {
    const sec = Math.round(i * step * 10) / 10;
    marks.push({ sec, label: rulerLabel(sec) });
  }
  return marks;
}

/** Zoom that shows the whole edit in [widthPx] (Fit). */
export function fitZoom(totalSec: number, widthPx: number): number {
  if (totalSec <= 0) return ZOOM.start;
  return clampZoom((widthPx - 2 * LANE_INSET) / totalSec);
}

/** Width of everything on the timeline at this zoom, px. */
export const contentWidth = (totalSec: number, pxPerSec: number): number =>
  xOf(totalSec, pxPerSec) + LANE_INSET;

/**
 * Scroll position that keeps edit second [sec] at [viewX] (px from the
 * view's left edge) after zooming to [pxPerSec] (⌘ + wheel, the slider).
 */
export function scrollKeeping(
  sec: number,
  viewX: number,
  pxPerSec: number,
): number {
  return Math.max(0, xOf(sec, pxPerSec) - viewX);
}

/**
 * Where to scroll so the playhead stays in view while playing: a page on
 * when it runs off the right edge (or is left of the view), else unchanged.
 */
export function followScroll(
  playheadX: number,
  scrollLeft: number,
  viewWidth: number,
): number {
  const margin = Math.min(48, viewWidth / 4);
  if (playheadX < scrollLeft || playheadX > scrollLeft + viewWidth - margin) {
    return Math.max(0, playheadX - margin);
  }
  return scrollLeft;
}

/**
 * Dragging a clip: the gap it would land in (0 = before the first clip,
 * n = after the last), the one nearest [sec] by the clips' middles.
 * [starts] = where each clip starts, then the edit's end.
 */
export function dropSlot(starts: readonly number[], sec: number): number {
  const n = starts.length - 1;
  for (let i = 0; i < n; i++) {
    if (sec < (starts[i] + starts[i + 1]) / 2) return i;
  }
  return n;
}

/** Where clip [from] goes when dropped in gap [slot] (null: it stays). */
export function indexForSlot(from: number, slot: number): number | null {
  const to = slot > from ? slot - 1 : slot;
  return to === from ? null : to;
}

import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { editGrid, editLengthSec, setTransitionOut } from '../edit';
import { FREE_GRID } from '../longEdit';
import { PRESETS } from '../presets';
import {
  bestPart,
  dragEdge,
  edgeBlocked,
  regrid,
  setClipRange,
  slideSpan,
  trimBounds,
} from '../trim';
import type { TimelineClip } from '../../types/timeline';

// 120 BPM: a beat every 0.5 s.
const grid = editGrid(makeTrack(120, 120), 0);

const clip = (
  id: string,
  uri: string,
  inSec: number,
  beats = 4,
): TimelineClip => ({
  id,
  uri,
  inSec,
  outSec: inSec + beats * 0.5,
  reasons: [],
  score: 0.5,
  beatCount: beats,
  sourceDurationSec: 20,
});

describe('trimBounds', () => {
  it('stops at the source ends and at other moments of the same video', () => {
    const clips = [clip('a', 'u', 2), clip('b', 'u', 10), clip('c', 'w', 0)];
    expect(trimBounds(clips, 0, 20)).toEqual({ lo: 0, hi: 10 });
    expect(trimBounds(clips, 1, 20)).toEqual({ lo: 4, hi: 20 });
    expect(trimBounds(clips, 2, 20)).toEqual({ lo: 0, hi: 20 });
  });
});

describe('slideSpan / edgeBlocked', () => {
  const span = { inSec: 2, outSec: 5 };
  const bounds = { lo: 1, hi: 9 };
  it('slides in 0.1 s steps, same length, and stops at a neighbour', () => {
    expect(slideSpan(span, 0.52, bounds)).toEqual({
      inSec: 2.5,
      outSec: 5.5,
      blocked: false,
    });
    expect(slideSpan(span, 10, bounds)).toEqual({
      inSec: 6,
      outSec: 9,
      blocked: true,
    });
    expect(slideSpan(span, -3, bounds)).toMatchObject({
      inSec: 1,
      blocked: true,
    });
  });
  it('says when an edge asks for more room than there is', () => {
    expect(edgeBlocked(span, 'end', 3.5, 0.5, bounds)).toBe(false);
    expect(edgeBlocked(span, 'end', 5, 0.5, bounds)).toBe(true);
    expect(edgeBlocked(span, 'start', 3, 0.5, bounds)).toBe(true); // too short
    expect(edgeBlocked(span, 'start', -1, 0.5, bounds)).toBe(false);
    expect(edgeBlocked(span, 'start', -2, 0.5, bounds)).toBe(true);
  });
});

describe('dragEdge', () => {
  const span = { inSec: 2, outSec: 5 };
  const bounds = { lo: 0, hi: 8 };
  it('moves one edge in whole steps, the other stays', () => {
    expect(dragEdge(span, 'end', 1.1, 0.5, bounds)).toEqual({
      inSec: 2,
      outSec: 6,
    });
    expect(dragEdge(span, 'start', 0.6, 0.5, bounds)).toEqual({
      inSec: 2.5,
      outSec: 5,
    });
    // 0.1 s steps when Cut on the beat is off.
    expect(dragEdge(span, 'end', 0.33, 0.1, bounds)).toEqual({
      inSec: 2,
      outSec: 5.3,
    });
  });
  it('keeps at least one step and stays inside the bounds', () => {
    expect(dragEdge(span, 'end', -10, 0.5, bounds)).toEqual({
      inSec: 2,
      outSec: 2.5,
    });
    expect(dragEdge(span, 'end', 10, 0.5, bounds)).toEqual({
      inSec: 2,
      outSec: 8,
    });
    expect(dragEdge(span, 'start', -10, 0.5, bounds)).toEqual({
      inSec: 0,
      outSec: 5,
    });
  });
});

describe('bestPart', () => {
  const loud = makeSignals({
    uri: 'u',
    durationSec: 20,
    rms: t => (Math.abs(t - 12) < 1.5 ? 0.9 : 0.05),
    peak: t => (Math.abs(t - 12) < 1.5 ? 1 : 0.1),
  });
  it('finds the loudest part, the length asked for', () => {
    const best = bestPart(loud, PRESETS.action, 3, { lo: 0, hi: 20 });
    expect(best).not.toBeNull();
    expect(best!.outSec - best!.inSec).toBeCloseTo(3);
    expect(best!.inSec).toBeLessThan(12.5);
    expect(best!.outSec).toBeGreaterThan(11.5);
    expect(best!.reasons.length).toBeGreaterThan(0);
  });
  it('stays inside the bounds, or finds nothing', () => {
    const inside = bestPart(loud, PRESETS.action, 3, { lo: 0, hi: 9 });
    if (inside) expect(inside.outSec).toBeLessThanOrEqual(9);
    expect(bestPart(loud, PRESETS.action, 3, { lo: 0, hi: 2 })).toBeNull();
  });
});

describe('setClipRange', () => {
  it('sets the part in whole beats, marks it yours, keeps cuts on beats', () => {
    const clips = [clip('a', 'u', 2), clip('b', 'w', 0)];
    const next = setClipRange(clips, grid, 0, { inSec: 6, outSec: 9 });
    expect(next[0]).toMatchObject({
      inSec: 6,
      outSec: 9,
      beatCount: 6,
      origin: 'user',
    });
    expect(next[1]).toEqual(clips[1]);
    expect((editLengthSec(next) / 0.5) % 1).toBeCloseTo(0);
  });
});

describe('regrid', () => {
  it('off → 0.1 s steps and back, keeping lengths and transition seconds', () => {
    const clips = setTransitionOut(
      [clip('a', 'u', 2), clip('b', 'w', 0)],
      grid,
      0,
      { type: 'dip', beats: 1 },
    );
    const free = regrid(clips, grid, [...FREE_GRID]);
    expect(free[0].outSec - free[0].inSec).toBeCloseTo(2);
    expect(free[0].transitionOut?.durationSec).toBeCloseTo(0.5);
    const back = regrid(free, [...FREE_GRID], grid);
    expect(back[0].beatCount).toBe(4);
    expect(back[0].transitionOut?.beats).toBe(1);
  });
});

import { forNative, withSpeedSteps } from '../native';
import {
  RAMP_STEPS,
  addRampPoint,
  effectiveSpeed,
  flatRamp,
  moveRampPoint,
  normalizeRamp,
  rampFractionAt,
  rampSpeedAt,
  rampTimeAt,
  removeRampPoint,
  splitRamp,
} from '../speed';
import { editSecOf } from '../edit';
import { setClipSpeed } from '../clipTools';
import type { RampPoint, Timeline, TimelineClip } from '../../types/timeline';

const dip: RampPoint[] = [
  { t: 0, speed: 2 },
  { t: 0.5, speed: 0.5 },
  { t: 1, speed: 2 },
];

describe('ramp curve', () => {
  it('passes through its points and stays between them', () => {
    expect(rampSpeedAt(dip, 0)).toBeCloseTo(2);
    expect(rampSpeedAt(dip, 0.5)).toBeCloseTo(0.5);
    expect(rampSpeedAt(dip, 1)).toBeCloseTo(2);
    const mid = rampSpeedAt(dip, 0.25);
    expect(mid).toBeLessThan(2);
    expect(mid).toBeGreaterThan(0.5);
    // Log scale: half-way between 2× and 0.5× is 1×.
    expect(mid).toBeCloseTo(1);
  });

  it('is one speed when flat', () => {
    expect(effectiveSpeed(flatRamp(2))).toBeCloseTo(2);
    expect(effectiveSpeed(flatRamp(0.5))).toBeCloseTo(0.5);
  });

  it('a slow middle makes the clip longer on the edit', () => {
    const clip: TimelineClip = {
      id: 'a',
      uri: 'u',
      inSec: 0,
      outSec: 4,
      reasons: [],
      score: 0.5,
      speedRamp: dip,
    };
    const flat = editSecOf({ ...clip, speedRamp: flatRamp(2) });
    expect(editSecOf(clip)).toBeGreaterThan(flat);
    // Time and fraction are inverses.
    const sec = rampTimeAt(dip, 4, 0.3);
    expect(rampFractionAt(dip, 4, sec)).toBeCloseTo(0.3, 3);
    expect(rampTimeAt(dip, 4, 1)).toBeCloseTo(editSecOf(clip), 6);
  });
});

describe('editing points', () => {
  it('keeps ends at 0 and 1 and in range', () => {
    expect(normalizeRamp([{ t: 0.3, speed: 9 }])).toEqual([
      { t: 0, speed: 4 },
      { t: 0.3, speed: 4 },
      { t: 1, speed: 4 },
    ]);
  });

  it('adds, moves between neighbours, and removes only inner points', () => {
    const added = addRampPoint(flatRamp(1), 0.4, 0.3);
    expect(added?.map(p => p.t)).toEqual([0, 0.4, 1]);
    expect(addRampPoint(dip, 0.51)).toBeNull(); // too close
    const moved = moveRampPoint(dip, 1, 0.99, 3);
    expect(moved[1].t).toBeLessThan(1);
    expect(moved[1].speed).toBe(3);
    // End points move only up and down.
    expect(moveRampPoint(dip, 0, 0.4, 1)[0].t).toBe(0);
    expect(removeRampPoint(dip, 0)).toEqual(dip);
    expect(removeRampPoint(dip, 1)).toHaveLength(2);
  });

  it('splits into two ramps with the same total length', () => {
    const [a, b] = splitRamp(dip, 0.5);
    expect(a[a.length - 1].speed).toBeCloseTo(0.5);
    expect(b[0].speed).toBeCloseTo(0.5);
    expect(a[0].t).toBe(0);
    expect(b[b.length - 1].t).toBe(1);
  });
});

describe('forNative', () => {
  const clip: TimelineClip = {
    id: 'a',
    uri: 'u',
    inSec: 2,
    outSec: 6,
    reasons: [],
    score: 0.5,
    speedRamp: dip,
  };

  it('sends a ramp as source steps that cover the clip', () => {
    const steps = withSpeedSteps(clip).speedSteps ?? [];
    expect(steps).toHaveLength(RAMP_STEPS);
    expect(steps[0].fromSec).toBe(2);
    expect(steps[steps.length - 1].toSec).toBeCloseTo(6);
    expect(withSpeedSteps(clip).speedRamp).toBeUndefined();
    // Steps play for exactly the clip's time on the edit.
    const played = steps.reduce(
      (s, st) => s + (st.toSec - st.fromSec) / st.speed,
      0,
    );
    expect(played).toBeCloseTo(editSecOf(clip), 6);
  });

  it('leaves clips without a ramp alone', () => {
    const plain = { ...clip, speedRamp: undefined };
    expect(withSpeedSteps(plain)).toBe(plain);
    const tl = {
      version: 2,
      clips: [clip],
      music: { trackId: 'x', uri: 'y', startSec: 0 },
    } as unknown as Timeline;
    expect(forNative(tl, []).clips[0].speedSteps).toHaveLength(RAMP_STEPS);
  });
  it('plays muted music as no music', () => {
    const tl = {
      version: 2,
      clips: [],
      music: { trackId: 'x', uri: 'y', startSec: 0, gainDb: 0, muted: true },
    } as unknown as Timeline;
    const sent = forNative(tl, []);
    expect(sent.music.off).toBe(true);
    expect(sent.music.muted).toBeUndefined();
    expect(
      forNative({ ...tl, music: { ...tl.music, muted: undefined } }, []).music
        .off,
    ).toBeUndefined();
  });
});

describe('setClipSpeed', () => {
  // 120 BPM grid: a beat every 0.5 s.
  const grid = Array.from({ length: 200 }, (_, i) => i * 0.5);
  const clip = (id: string, inSec: number): TimelineClip => ({
    id,
    uri: `u/${id}`,
    inSec,
    outSec: inSec + 2,
    reasons: [],
    score: 0.5,
    beatCount: 4,
    sourceDurationSec: 30,
  });
  const clips = [clip('a', 0), clip('b', 5)];

  it('keeps every cut on a beat and marks the clip yours', () => {
    const next = setClipSpeed(clips, grid, 0, { ramp: dip });
    const a = next[0];
    expect(a.origin).toBe('user');
    expect(a.speedRamp).toBeDefined();
    const beats = editSecOf(a) / 0.5;
    expect(Math.abs(beats - Math.round(beats))).toBeLessThan(0.02);
    // The second clip still starts on a beat.
    expect(next[1].beatCount).toBe(4);
  });

  it('saves a flat ramp as one speed and 1× as nothing', () => {
    const two = setClipSpeed(clips, grid, 0, { ramp: flatRamp(2) })[0];
    expect(two.speed).toBe(2);
    expect(two.speedRamp).toBeUndefined();
    const one = setClipSpeed(clips, grid, 0, { speed: 1 })[0];
    expect(one.speed).toBeUndefined();
  });
});

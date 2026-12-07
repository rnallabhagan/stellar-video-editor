import type { TimelineClip } from 'stellar-core/types/timeline';
import { effectsAt, punch } from '../clipEffects';
import { adjustColor, bakeLut, changesColor, LUT_SIZE } from '../lookLut';

const clip = (patch: Partial<TimelineClip> = {}): TimelineClip => ({
  id: 'c',
  uri: 'v',
  inSec: 0,
  outSec: 4,
  reasons: [],
  score: 1,
  beatCount: 4,
  ...patch,
});

const zero = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  warmth: 0,
  vignette: 0,
  sharpen: 0,
  fade: 0,
  grain: 0,
};

describe('look LUT (LookMath)', () => {
  it('no look leaves colours alone; the LUT is identity', () => {
    expect(changesColor(clip())).toBe(false);
    expect(adjustColor([0.2, 0.5, 0.8], zero)).toEqual([0.2, 0.5, 0.8]);
    const lut = bakeLut(clip(), 3);
    expect([...lut.slice(0, 4)]).toEqual([0, 0, 0, 255]);
    expect([...lut.slice(-4)]).toEqual([255, 255, 255, 255]);
  });

  it('fade lifts black to 25 % at full; exposure +1 doubles', () => {
    expect(adjustColor([0, 0, 0], { ...zero, fade: 1 })[0]).toBeCloseTo(0.25);
    expect(
      adjustColor([0.2, 0.2, 0.2], { ...zero, exposure: 1 })[0],
    ).toBeCloseTo(0.4);
  });

  it('a filter changes the LUT; vignette alone does not', () => {
    expect(changesColor(clip({ adjust: { vignette: 0.5 } }))).toBe(false);
    const ember = clip({ filterId: 'ember' });
    expect(changesColor(ember)).toBe(true);
    const lut = bakeLut(ember);
    expect(lut.length).toBe(LUT_SIZE ** 3 * 4);
    expect(lut).not.toEqual(bakeLut(clip()));
  });
});

describe('clip effects on the edit clock', () => {
  const fx = clip({
    effects: [
      {
        type: 'zoomPunch',
        startBeat: 0,
        beats: 1,
        strength: 1,
        startSec: 1,
        durationSec: 1,
      },
      {
        type: 'glow',
        startBeat: 2,
        beats: 1,
        strength: 0.5,
        startSec: 2,
        durationSec: 1,
      },
    ],
  });

  it('nothing outside an effect', () => {
    expect(effectsAt(fx, 0.5, 4)).toMatchObject({ zoom: 1, glow: 0 });
  });

  it('zoom punch peaks early, glow holds in the middle', () => {
    expect(punch(0.15)).toBeCloseTo(1);
    expect(effectsAt(fx, 1.15, 4).zoom).toBeCloseTo(1.18);
    expect(effectsAt(fx, 2.5, 4).glow).toBeCloseTo(0.5);
  });
});

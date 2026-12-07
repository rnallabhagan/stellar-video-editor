import type { ClipSignals } from '../../types/signals';
import type { TimelineClip } from '../../types/timeline';
import {
  aspectForClips,
  aspectRatio,
  clampFocus,
  clipsForAspect,
  fillWindow,
  outputSize,
  smartFocus,
  uprightSize,
  uprightPoint,
} from '../frame';
import { isPhotoUri } from '../photos';

describe('output shapes', () => {
  it('sizes every aspect from its short side, in even pixels', () => {
    expect(outputSize('16:9', 1080)).toEqual({ width: 1920, height: 1080 });
    expect(outputSize('9:16', 1080)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize('1:1', 720)).toEqual({ width: 720, height: 720 });
    expect(outputSize('4:5', 1080)).toEqual({ width: 1080, height: 1350 });
    expect(outputSize('16:9', 720)).toEqual({ width: 1280, height: 720 });
    expect(aspectRatio('4:5')).toBeCloseTo(0.8);
  });

  it('turns the source upright', () => {
    expect(uprightSize(1920, 1080, 90)).toEqual({ width: 1080, height: 1920 });
    expect(uprightSize(1920, 1080, 180)).toEqual({ width: 1920, height: 1080 });
  });
});

describe('fillWindow', () => {
  it('cuts a 9:16 strip out of a landscape clip, centred by default', () => {
    const w = fillWindow(1920, 1080, '9:16');
    expect(w.h).toBe(1);
    expect(w.w).toBeCloseTo(0.3164, 3);
    expect(w.x + w.w / 2).toBeCloseTo(0.5);
  });

  it('follows the focus but never leaves the frame', () => {
    const right = fillWindow(1920, 1080, '9:16', { x: 0.95, y: 0.5 });
    expect(right.x + right.w).toBeCloseTo(1);
    const left = fillWindow(1920, 1080, '9:16', { x: 0.2, y: 0.5 });
    expect(left.x + left.w / 2).toBeCloseTo(0.2);
  });

  it('cuts top and bottom off a portrait clip in 16:9', () => {
    const w = fillWindow(1080, 1920, '16:9', { x: 0.5, y: 0.1 });
    expect(w.w).toBe(1);
    expect(w.y).toBe(0);
    expect(clampFocus(1080, 1920, '16:9', { x: 0.9, y: 0.1 }).x).toBe(0.5);
  });
});

const signals = (over: Partial<ClipSignals>): ClipSignals => ({
  analyzerVersion: 5,
  uri: 'a',
  durationSec: 10,
  width: 1920,
  height: 1080,
  rotation: 0,
  createdAtMs: null,
  frameTimes: [0, 1, 2, 3],
  motion: [0, 0.2, 0.4, 0],
  blur: [],
  brightness: [],
  clipped: [],
  sceneCuts: [],
  faceTimes: [0, 1, 2, 3],
  faceCount: [0, 0, 0, 0],
  faceArea: [0, 0, 0, 0],
  smile: [-1, -1, -1, -1],
  audioTimes: [],
  rms: [],
  peak: [],
  hasAudio: false,
  ...over,
});

describe('smartFocus', () => {
  it('centres on the faces inside the clip, bigger faces counting more', () => {
    const s = signals({
      faceX: [0.1, 0.8, 0.2, -1],
      faceY: [0.5, 0.4, 0.4, -1],
      faceArea: [0.5, 0.3, 0.1, 0],
    });
    const f = smartFocus(s, 1, 3);
    expect(f.x).toBeCloseTo((0.8 * 0.3 + 0.2 * 0.1) / 0.4);
    expect(f.y).toBeCloseTo(0.4);
  });

  it('falls back to where the picture moves, then the centre', () => {
    const s = signals({
      faceX: [-1, -1, -1, -1],
      faceY: [-1, -1, -1, -1],
      motionX: [-1, 0.7, 0.9, -1],
      motionY: [-1, 0.5, 0.2, -1],
    });
    const f = smartFocus(s, 0, 3);
    expect(f.x).toBeCloseTo((0.7 * 0.2 + 0.9 * 0.4) / 0.6);
    expect(smartFocus(signals({}), 0, 3)).toEqual({ x: 0.5, y: 0.5 });
    expect(smartFocus(undefined, 0, 3)).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe('clipsForAspect', () => {
  const clip = (
    id: string,
    over: Partial<TimelineClip> = {},
  ): TimelineClip => ({
    id,
    uri: id,
    inSec: 0,
    outSec: 2,
    reasons: [],
    score: 0.5,
    ...over,
  });

  it('fills the frame with clips the user has not set', () => {
    const next = clipsForAspect(
      [clip('a'), clip('b', { fit: 'fit' })],
      '9:16',
      () => ({ x: 0.3, y: 0.5 }),
    );
    expect(next[0]).toMatchObject({ fit: 'fill', focus: { x: 0.3, y: 0.5 } });
    expect(next[1].fit).toBe('fit');
  });

  it('fills 16:9 too, the same for Best parts and Long video', () => {
    expect(
      clipsForAspect([clip('a')], '16:9', () => ({ x: 0.5, y: 0.4 }))[0],
    ).toMatchObject({ fit: 'fill', focus: { x: 0.5, y: 0.4 } });
  });

  it('changes nothing going back to 16:9', () => {
    const clips = [clip('a', { fit: 'fill' })];
    expect(clipsForAspect(clips, '16:9', () => ({ x: 0, y: 0 }))).toEqual(
      clips,
    );
  });
});

describe('aspectForClips', () => {
  const clip = (w: number, h: number, durationSec: number, rotation = 0) => ({
    width: w,
    height: h,
    rotation,
    durationSec,
  });
  it('follows most of the clip time', () => {
    // Phone footage stored wide with 90° rotation is upright.
    expect(aspectForClips([clip(1920, 1080, 10, 90)])).toBe('9:16');
    expect(aspectForClips([clip(1920, 1080, 10)])).toBe('16:9');
    expect(aspectForClips([clip(1080, 1920, 4), clip(1920, 1080, 6)])).toBe(
      '16:9',
    );
    expect(aspectForClips([clip(1080, 1920, 7), clip(1920, 1080, 6)])).toBe(
      '9:16',
    );
  });
  it('has no lead for square-ish clips, ties or nothing', () => {
    expect(aspectForClips([])).toBeNull();
    expect(
      aspectForClips([clip(1080, 1080, 9), clip(1000, 1080, 9)]),
    ).toBeNull();
    expect(
      aspectForClips([clip(1080, 1920, 5), clip(1920, 1080, 5)]),
    ).toBeNull();
  });
});

describe('isPhotoUri', () => {
  it('knows the still videos made from photos, on both platforms', () => {
    expect(
      isPhotoUri('file:///data/user/0/x/files/photos/photo-0a1b2c3d.mp4'),
    ).toBe(true);
    expect(
      isPhotoUri(
        'file:///var/x/Application%20Support/Picked/photo-9f8e/photo.mp4',
      ),
    ).toBe(true);
    expect(isPhotoUri('content://media/external/video/media/41')).toBe(false);
    expect(isPhotoUri('file:///var/x/Picked/ABC/IMG_0001.MOV')).toBe(false);
  });
});

describe('uprightPoint', () => {
  // The same cases as Android VisualSignalsTest / iOS ClipFrame.
  it('turns a stored-frame point upright', () => {
    expect(uprightPoint(0.75, 0.25, 0)).toEqual({ x: 0.75, y: 0.25 });
    expect(uprightPoint(7 / 8, 1 / 4, 90)).toEqual({ x: 1 - 1 / 4, y: 7 / 8 });
    expect(uprightPoint(0.75, 0.25, 180)).toEqual({ x: 0.25, y: 0.75 });
    expect(uprightPoint(0.75, 0.25, 270)).toEqual({ x: 0.25, y: 0.25 });
    expect(uprightPoint(0.75, 0.25, -90)).toEqual({ x: 0.25, y: 0.25 });
  });
});

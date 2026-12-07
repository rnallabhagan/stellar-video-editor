import { makeTrack } from '../__fixtures__/tracks';
import {
  duplicateClip,
  fitZoom,
  flipClip,
  frameZoomOf,
  rotateClip,
  setFrameZoom,
  stepFrameZoom,
  setClipVolume,
  splitClip,
  zoomCrop,
  zoomOf,
} from '../clipTools';
import { editGrid } from '../edit';
import type { TimelineClip } from '../../types/timeline';

// 120 BPM: a beat every 0.5 s.
const grid = editGrid(makeTrack(120, 120), 0);
const clip = (id: string, inSec: number, beats = 4): TimelineClip => ({
  id,
  uri: `content://v/${id}`,
  inSec,
  outSec: inSec + beats * 0.5,
  reasons: [],
  score: 0.5,
  beatCount: beats,
  sourceDurationSec: 20,
});

describe('splitClip', () => {
  it('splits on the nearest beat; the second half keeps the transition', () => {
    const a = {
      ...clip('a', 4),
      transitionOut: { type: 'dip' as const, beats: 1, durationSec: 0.5 },
    };
    const next = splitClip([a, clip('b', 1)], grid, 0, 0.9, 'a2');
    expect(next).not.toBeNull();
    const [first, second, b] = next!;
    expect(first).toMatchObject({ id: 'a', inSec: 4, outSec: 5, beatCount: 2 });
    expect(first.transitionOut).toBeUndefined();
    expect(second).toMatchObject({
      id: 'a2',
      inSec: 5,
      outSec: 6,
      beatCount: 2,
      origin: 'user',
    });
    expect(second.transitionOut?.type).toBe('dip');
    expect(b.id).toBe('b');
  });

  it('refuses one-beat clips and splits at the ends', () => {
    expect(splitClip([clip('a', 0, 1)], grid, 0, 0.25, 'x')).toBeNull();
    expect(splitClip([clip('a', 0, 4)], grid, 0, 0.1, 'x')).toBeNull();
    expect(splitClip([clip('a', 0, 4)], grid, 0, 1.95, 'x')).toBeNull();
  });
});

describe('duplicateClip', () => {
  it('puts a copy right after the clip', () => {
    const next = duplicateClip([clip('a', 2), clip('b', 0)], grid, 0, 'a2')!;
    expect(next.map(c => c.id)).toEqual(['a', 'a2', 'b']);
    expect(next[1]).toMatchObject({ inSec: 2, outSec: 4, origin: 'user' });
  });
});

describe('rotate, flip, volume', () => {
  it('turns a quarter at a time and resets the Fill focus', () => {
    let clips: TimelineClip[] = [
      { ...clip('a', 0), focus: { x: 0.2, y: 0.5 } },
    ];
    clips = rotateClip(clips, 0);
    expect(clips[0].rotation).toBe(90);
    expect(clips[0].focus).toBeUndefined();
    for (let i = 0; i < 3; i++) clips = rotateClip(clips, 0);
    expect(clips[0].rotation).toBeUndefined();
  });

  it('flips on and off', () => {
    const on = flipClip([clip('a', 0)], 0, 'h');
    expect(on[0].flipH).toBe(true);
    expect(flipClip(on, 0, 'h')[0].flipH).toBeUndefined();
    expect(flipClip(on, 0, 'v')[0]).toMatchObject({ flipH: true, flipV: true });
  });

  it('keeps the volume 0–2 and leaves 1 out', () => {
    expect(setClipVolume([clip('a', 0)], 0, 0)[0].volume).toBe(0);
    expect(setClipVolume([clip('a', 0)], 0, 5)[0].volume).toBe(2);
    expect(
      setClipVolume([{ ...clip('a', 0), volume: 0.5 }], 0, 1)[0].volume,
    ).toBeUndefined();
  });
});

describe('zoom (crop tool)', () => {
  it('crops the middle of the frame', () => {
    expect(zoomCrop(1)).toBeUndefined();
    expect(zoomCrop(2)).toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
    expect(zoomOf({ crop: zoomCrop(1.25) })).toBe(1.25);
    expect(zoomOf({})).toBe(1);
  });
});

describe('frame zoom (Fit & zoom − / +)', () => {
  // An upright 9:16 phone clip in a 16:9 edit: Fill shows 0.316 of its height.
  const src = { width: 1080, height: 1920 };
  const one = [
    { id: 'a', uri: 'u', inSec: 0, outSec: 2, reasons: [], score: 0 },
  ];

  it('zooms out from Fill towards the whole frame, around the focus', () => {
    expect(fitZoom(src, '16:9')).toBeCloseTo(0.316, 3);
    const [half] = setFrameZoom(one, 0, 0.5, src, '16:9', { x: 0.5, y: 0.2 });
    expect(half.fit).toBe('fit');
    expect(half.crop).toEqual({ x: 0, y: 0, w: 1, h: 0.633 });
    expect(frameZoomOf(half, src, '16:9')).toBeCloseTo(0.5, 2);
    const [whole] = setFrameZoom(one, 0, 0.316, src, '16:9');
    expect(whole.crop).toBeUndefined();
    expect(frameZoomOf(whole, src, '16:9')).toBeCloseTo(0.316, 3);
  });

  it('zooms in as Fill with a centred crop, and steps both ways', () => {
    const [two] = setFrameZoom(one, 0, 2, src, '16:9');
    expect(two.fit).toBe('fill');
    expect(frameZoomOf(two, src, '16:9')).toBe(2);
    expect(stepFrameZoom(1, 1, src, '16:9')).toBe(1.1);
    expect(stepFrameZoom(0.4, -1, src, '16:9')).toBeCloseTo(0.316, 3);
    expect(stepFrameZoom(0.316, -1, src, '16:9')).toBeNull();
    expect(stepFrameZoom(2, 1, src, '16:9')).toBeNull();
  });
});

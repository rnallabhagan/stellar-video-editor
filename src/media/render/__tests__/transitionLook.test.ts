import type { TransitionType } from 'stellar-core/types/timeline';
import {
  BLUR_MAX,
  LUMA_SOFT,
  WHIP_MAX,
  ZOOM_MAX,
  lumaAlpha,
  previewLookAt,
  previewMoment,
  previewStillSec,
  transitionLookAt,
} from '../transitionLook';
import { applyAffine } from '../framing';
import { stillToSource } from '../transitionPreview';

const TYPES: TransitionType[] = [
  'cut',
  'dip',
  'crossfade',
  'slide',
  'zoom',
  'whip',
  'blur',
  'luma',
  'match',
];

/** What the picture shows: only A, only B, as shot. */
const shows = (type: TransitionType, p: number): 'A' | 'B' | 'both' => {
  const l = transitionLookAt(type, p);
  const plain =
    l.brightness === 1 &&
    l.scale === 1 &&
    l.smear === 0 &&
    l.blur === 0 &&
    l.lumaThreshold === null &&
    l.aX === 0 &&
    l.bX === 0;
  if (!plain) return 'both';
  return l.mix === 0 ? 'A' : l.mix === 1 ? 'B' : 'both';
};

describe('transition looks (the phone’s maths)', () => {
  it('start on clip A and end on clip B, as shot', () => {
    for (const type of TYPES) {
      expect(shows(type, 0)).toBe('A');
      expect(shows(type, 1)).toBe('B');
    }
  });

  it('on the cut: black, peak zoom and blur, half mixed, half pushed', () => {
    expect(transitionLookAt('dip', 0.5).brightness).toBe(0);
    expect(transitionLookAt('dip', 0.25).brightness).toBeCloseTo(0.5);
    expect(transitionLookAt('zoom', 0.5).scale).toBeCloseTo(ZOOM_MAX);
    expect(transitionLookAt('blur', 0.5).blur).toBeCloseTo(BLUR_MAX);
    expect(transitionLookAt('crossfade', 0.5).mix).toBe(0.5);
    const slide = transitionLookAt('slide', 0.5);
    expect(slide.aX).toBeCloseTo(-0.5);
    expect(slide.bX).toBeCloseTo(0.5);
    // Whip: fastest (and most smeared) in the middle.
    expect(transitionLookAt('whip', 0.5).smear).toBeCloseTo(WHIP_MAX);
    expect(transitionLookAt('whip', 0.1).smear).toBeLessThan(WHIP_MAX / 2);
  });

  it('one-picture looks switch on the cut', () => {
    for (const type of ['cut', 'match', 'dip', 'zoom', 'blur'] as const) {
      expect(transitionLookAt(type, 0.49).mix).toBe(0);
      expect(transitionLookAt(type, 0.5).mix).toBe(1);
    }
  });

  it('luma wipe: darkest first, all shown at the end', () => {
    const mid = transitionLookAt('luma', 0.5).lumaThreshold ?? -1;
    expect(mid).toBeCloseTo(0.5 * (1 + 2 * LUMA_SOFT));
    expect(lumaAlpha(0.1, mid)).toBe(1);
    expect(lumaAlpha(0.9, mid)).toBe(0);
    const late = transitionLookAt('luma', 0.999).lumaThreshold ?? -1;
    expect(lumaAlpha(1, late)).toBeGreaterThan(0.99);
  });

  it('zoom, blur and the dip are symmetric about the cut', () => {
    for (const p of [0.1, 0.3, 0.45]) {
      expect(transitionLookAt('zoom', p).scale).toBeCloseTo(
        transitionLookAt('zoom', 1 - p).scale,
      );
      expect(transitionLookAt('blur', p).blur).toBeCloseTo(
        transitionLookAt('blur', 1 - p).blur,
      );
    }
  });
});

describe('preview loop', () => {
  it('puts the transition on the loop’s cut, wrapped and capped', () => {
    expect(previewMoment(1.5, 1).progress).toBeCloseTo(0.5);
    expect(previewMoment(1.0, 1).progress).toBeCloseTo(0);
    expect(previewMoment(0.9, 1).progress).toBeNull();
    expect(previewMoment(4.5, 1).progress).toBeCloseTo(0.5); // wrapped
    expect(previewMoment(0.1, 10).progress).toBeCloseTo(0.1 / 3); // capped
    expect(previewMoment(1.5, 0).progress).toBeNull(); // instant cut
  });

  it('blends each clip’s two stills across its half', () => {
    expect(previewMoment(0, 1)).toMatchObject({ aFrame: 0, bFrame: 0 });
    expect(previewMoment(0.75, 1).aFrame).toBeCloseTo(0.5);
    expect(previewMoment(2.25, 1).bFrame).toBeCloseTo(0.5);
  });

  it('a still shows the transition 35 % in (a Fade isn’t plain black)', () => {
    expect(previewMoment(previewStillSec(1), 1).progress).toBeCloseTo(0.35);
    expect(
      previewLookAt('dip', previewStillSec(1), 1).brightness,
    ).toBeGreaterThan(0.2);
    expect(previewLookAt('cut', previewStillSec(0), 0).mix).toBe(0);
  });

  it('shows A before and B after the transition', () => {
    expect(previewLookAt('crossfade', 0.2, 1).mix).toBe(0);
    expect(previewLookAt('crossfade', 2.8, 1).mix).toBe(1);
    expect(previewLookAt('cut', 1.4, 0).mix).toBe(0);
    expect(previewLookAt('cut', 1.5, 0).mix).toBe(1);
  });
});

describe('a clip’s framing in the transition preview', () => {
  const wide = { w: 1920, h: 1080 };
  const at = (m: ReturnType<typeof stillToSource>, x: number, y: number) =>
    applyAffine(m, x, y);

  it('no framing: filled and centred (as before)', () => {
    const m = stillToSource(wide, 90, 160);
    const [x0, y0] = at(m, 0, 0);
    const [x1, y1] = at(m, 1, 1);
    expect(y0).toBeCloseTo(0);
    expect(y1).toBeCloseTo(1);
    expect(x1 - x0).toBeCloseTo((90 / 160) * (1080 / 1920));
    expect((x0 + x1) / 2).toBeCloseTo(0.5);
    expect(stillToSource({ w: 0, h: 0 }, 10, 10)).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('Fill keeps the clip’s focus in view', () => {
    const m = stillToSource(wide, 90, 160, {
      fill: true,
      focus: { x: 0.9, y: 0.5 },
    });
    const [x0] = at(m, 0, 0);
    const [x1] = at(m, 1, 1);
    expect(x1).toBeCloseTo(1);
    expect(x0).toBeGreaterThan(0.5);
  });

  it('Fit shows the whole frame with black around it (outside 0–1)', () => {
    const m = stillToSource(wide, 90, 160, { fill: false });
    const [, y0] = at(m, 0, 0);
    const [x1, y1] = at(m, 1, 1);
    expect(x1).toBeCloseTo(1);
    expect(y0).toBeLessThan(0);
    expect(y1).toBeGreaterThan(1);
  });

  it('a mirrored clip samples mirrored', () => {
    const m = stillToSource(wide, 160, 90, { fill: true, flipH: true });
    expect(at(m, 0, 0.5)[0]).toBeCloseTo(1);
  });
});

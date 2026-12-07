import { uprightPoint } from 'stellar-core/engine/frame';
import {
  applyAffine,
  fillWindowForRatio,
  outputToSource,
  sourcePoint,
  type PictureParams,
} from '../framing';

const near = (a: number, b: number, eps = 1e-9): void =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(eps);
const nearPoint = (
  [x, y]: readonly [number, number],
  [ex, ey]: readonly [number, number],
): void => {
  near(x, ex);
  near(y, ey);
};

const landscape: PictureParams = {
  frameWidth: 1920,
  frameHeight: 1080,
  fileRotation: 0,
  fill: false,
};

describe('fill window (↔ Swift ClipFrame.window, Phase 13 test)', () => {
  it('matches the phone’s numbers', () => {
    const w = fillWindowForRatio(1920, 1080, 9 / 16, 0.95, 0.5);
    near(w.h, 1);
    near(w.w, 0.31640625);
    near(w.cx, 1 - w.w / 2);
    const p = fillWindowForRatio(1080, 1920, 16 / 9, 0.5, 0.1);
    near(p.w, 1);
    near(p.cy, p.h / 2);
  });
});

describe('where an output point samples the source', () => {
  it('fit, same shape: one to one', () => {
    nearPoint(sourcePoint(landscape, 1280, 720, 0, 0), [0, 0]);
    nearPoint(sourcePoint(landscape, 1280, 720, 0.25, 0.75), [0.25, 0.75]);
  });

  it('fit a wide frame into 9:16: letterboxed, black above and below', () => {
    // Scale 720 / 1920: 405 px tall, from y = 437.5 of 1280.
    nearPoint(sourcePoint(landscape, 720, 1280, 0.5, 0.5), [0.5, 0.5]);
    nearPoint(sourcePoint(landscape, 720, 1280, 0, 437.5 / 1280), [0, 0]);
    const [, above] = sourcePoint(landscape, 720, 1280, 0.5, 0.1);
    expect(above).toBeLessThan(0); // outside the frame: drawn black
  });

  it('fill 9:16 from a wide frame, focus at the right edge', () => {
    const fill = { ...landscape, fill: true, focus: { x: 0.95, y: 0.5 } };
    const w = 0.31640625;
    nearPoint(sourcePoint(fill, 720, 1280, 0.5, 0.5), [1 - w / 2, 0.5]);
    nearPoint(sourcePoint(fill, 720, 1280, 0, 0), [1 - w, 0]);
    nearPoint(sourcePoint(fill, 720, 1280, 1, 1), [1, 1]);
  });

  it('a phone’s portrait video (stored sideways, rotation 90) fills 9:16 upright', () => {
    const portrait = { ...landscape, fileRotation: 90 };
    // Upright top-left came from the stored frame's bottom-left…
    nearPoint(sourcePoint(portrait, 1080, 1920, 0, 0), [0, 1]);
    // …and agrees with core's uprightPoint (stored → upright) everywhere.
    for (const [sx, sy] of [
      [0.1, 0.2],
      [0.7, 0.4],
    ]) {
      const up = uprightPoint(sx, sy, 90);
      nearPoint(sourcePoint(portrait, 1080, 1920, up.x, up.y), [sx, sy]);
    }
  });

  it('the file’s rotation and the clip’s turn add up', () => {
    const full = { ...landscape, fileRotation: 90, turn: 270 };
    nearPoint(sourcePoint(full, 1280, 720, 0.3, 0.6), [0.3, 0.6]);
    const half = { ...landscape, turn: 180 };
    nearPoint(sourcePoint(half, 1280, 720, 0.3, 0.6), [0.7, 0.4]);
  });

  it('mirrors left–right and top–bottom', () => {
    nearPoint(
      sourcePoint({ ...landscape, flipH: true }, 1280, 720, 0.1, 0.5),
      [0.9, 0.5],
    );
    nearPoint(
      sourcePoint({ ...landscape, flipV: true }, 1280, 720, 0.1, 0.2),
      [0.1, 0.8],
    );
  });

  it('crops a part of the upright frame', () => {
    const crop = { ...landscape, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } };
    // 960 × 1080 left: fitted into a 960 × 1080 output, one to one.
    nearPoint(sourcePoint(crop, 960, 1080, 0, 0), [0.25, 0]);
    nearPoint(sourcePoint(crop, 960, 1080, 1, 1), [0.75, 1]);
  });

  it('the affine matrix gives the same points', () => {
    const p: PictureParams = {
      ...landscape,
      fileRotation: 270,
      flipH: true,
      crop: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 },
      fill: true,
      focus: { x: 0.3, y: 0.6 },
    };
    const m = outputToSource(p, 720, 1280);
    for (const [x, y] of [
      [0, 0],
      [1, 1],
      [0.2, 0.9],
      [0.65, 0.35],
    ]) {
      nearPoint(applyAffine(m, x, y), sourcePoint(p, 720, 1280, x, y));
    }
  });
});

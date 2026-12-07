import { MIN_FACE_WIDTH, type FoundFace } from './faceMeasure';
import type { GreyImage } from './uprightImage';

/** A square piece of the picture, in its pixels. */
export type Tile = {
  readonly x: number;
  readonly y: number;
  readonly size: number;
};

/** The detector's input: whatever it gets is squeezed into 128 × 128. */
const DETECTOR_INPUT_PX = 128;
/**
 * Faces about this wide in the detector's input are found reliably
 * (measured: 15 px missed, 21–27 px found).
 */
const RELIABLE_FACE_PX = 26;

/** Narrower faces than this, in a picture of `side` px, may be missed. */
const mayMissBelow = (side: number): number =>
  (side * RELIABLE_FACE_PX) / DETECTOR_INPUT_PX;

/**
 * Square pieces of the (upright) picture to look for faces in, besides the
 * whole picture. The detector squeezes its input into 128 px, so a face
 * the phone still counts (10 % of the width) is too small for it in a whole
 * frame, worst in portrait video. The smallest pieces are sized so such a
 * face comes out about 26 px; when that is much smaller than the picture's
 * short side (portrait), short-side squares cover the faces in between.
 *
 * Pieces of one size overlap by the widest face the next bigger pass (or
 * the whole picture) may miss, so every face sits whole in some pass where
 * it is big enough to be found.
 */
export function faceTiles(width: number, height: number): Tile[] {
  const short = Math.min(width, height);
  const small = Math.min(
    short,
    Math.round((width * MIN_FACE_WIDTH * DETECTOR_INPUT_PX) / RELIABLE_FACE_PX),
  );
  const sizes = small < short * 0.6 ? [short, small] : [small];
  let bigger = Math.max(width, height);
  return sizes.flatMap(size => {
    const tiles = gridTiles(width, height, size, mayMissBelow(bigger));
    bigger = size;
    return tiles;
  });
}

/**
 * Squares of one size covering the picture edge to edge, neighbours
 * overlapping by at least `overlap` px (at most ¾ of a square). None when
 * one square would be the whole picture.
 */
export function gridTiles(
  width: number,
  height: number,
  size: number,
  overlap: number,
): Tile[] {
  if (size <= 0 || (size >= width && size >= height)) return [];
  const maxStep = size - Math.min(Math.max(0, overlap), size * 0.75);
  const xs = starts(width, size, maxStep);
  const ys = starts(height, size, maxStep);
  return ys.flatMap(y => xs.map(x => ({ x, y, size })));
}

function starts(length: number, size: number, maxStep: number): number[] {
  if (size >= length) return [0];
  const count = 1 + Math.ceil((length - size) / maxStep);
  const step = (length - size) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(i * step));
}

/** The tile's pixels as their own picture. */
export function cropTile(image: GreyImage, tile: Tile): GreyImage {
  const rgba = new Uint8ClampedArray(tile.size * tile.size * 4);
  for (let row = 0; row < tile.size; row += 1) {
    const from = ((tile.y + row) * image.width + tile.x) * 4;
    rgba.set(
      image.rgba.subarray(from, from + tile.size * 4),
      row * tile.size * 4,
    );
  }
  return { width: tile.size, height: tile.size, rgba };
}

/** A face found in a tile, in 0–1 of the whole picture. */
export function faceFromTile(
  face: FoundFace,
  tile: Tile,
  image: Pick<GreyImage, 'width' | 'height'>,
): FoundFace {
  return {
    left: (tile.x + face.left * tile.size) / image.width,
    top: (tile.y + face.top * tile.size) / image.height,
    width: (face.width * tile.size) / image.width,
    height: (face.height * tile.size) / image.height,
    smile: face.smile,
  };
}

/** How close to a tile's edge (0–1 of the tile) counts as touching it. */
const EDGE = 0.005;

/**
 * True when a face found in a tile reaches one of the tile's **inner**
 * edges (an edge that isn't the picture's): the tile cut it, so its box is
 * wrong. Such a face sits whole in the next tile or in the whole picture.
 */
export function cutByTile(
  face: FoundFace,
  tile: Tile,
  image: Pick<GreyImage, 'width' | 'height'>,
): boolean {
  const innerLeft = tile.x > 0;
  const innerTop = tile.y > 0;
  const innerRight = tile.x + tile.size < image.width;
  const innerBottom = tile.y + tile.size < image.height;
  return (
    (innerLeft && face.left <= EDGE) ||
    (innerTop && face.top <= EDGE) ||
    (innerRight && face.left + face.width >= 1 - EDGE) ||
    (innerBottom && face.top + face.height >= 1 - EDGE)
  );
}

const centreInside = (a: FoundFace, b: FoundFace): boolean => {
  const x = a.left + a.width / 2;
  const y = a.top + a.height / 2;
  return (
    x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height
  );
};

const area = (f: FoundFace): number => f.width * f.height;

/**
 * One entry per face: a face found again (in another tile, or in a tile
 * and the whole picture) has its centre inside a face already kept, or the
 * other way round. The larger box of the two is kept (a face near a tile's
 * edge can come out a little smaller).
 */
export function mergeFaces(faces: readonly FoundFace[]): FoundFace[] {
  const kept: FoundFace[] = [];
  for (const face of faces) {
    const same = kept.findIndex(
      k => centreInside(face, k) || centreInside(k, face),
    );
    if (same < 0) kept.push(face);
    else if (area(face) > area(kept[same])) kept[same] = face;
  }
  return kept;
}

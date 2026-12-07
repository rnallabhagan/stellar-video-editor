import type { FoundFace } from '../faceMeasure';
import {
  cropTile,
  cutByTile,
  faceFromTile,
  faceTiles,
  gridTiles,
  mergeFaces,
  type Tile,
} from '../faceTiles';
import type { GreyImage } from '../uprightImage';

const face = (
  left: number,
  top: number,
  width: number,
  height: number,
  smile: number | null = null,
): FoundFace => ({ left, top, width, height, smile });

/** Tile sizes used for a picture, biggest first. */
const sizesOf = (tiles: Tile[]): number[] => [
  ...new Set(tiles.map(t => t.size)),
];

describe('gridTiles', () => {
  it('none when one square is the whole picture', () => {
    expect(gridTiles(270, 270, 270, 50)).toEqual([]);
    expect(gridTiles(200, 100, 300, 50)).toEqual([]);
  });

  it('covers the picture edge to edge, neighbours overlapping enough', () => {
    for (const [w, h, size, overlap] of [
      [480, 270, 236, 97.5],
      [270, 480, 133, 54.8],
      [270, 480, 270, 97.5],
      [480, 480, 236, 97.5],
    ]) {
      const tiles = gridTiles(w, h, size, overlap);
      const xs = [...new Set(tiles.map(t => t.x))];
      const ys = [...new Set(tiles.map(t => t.y))];
      for (const [starts, length] of [
        [xs, w],
        [ys, h],
      ] as const) {
        expect(starts[0]).toBe(0);
        expect(starts[starts.length - 1] + size).toBe(Math.max(size, length));
        for (let i = 1; i < starts.length; i += 1) {
          // Rounding to whole pixels can take half a pixel off.
          expect(size - (starts[i] - starts[i - 1])).toBeGreaterThanOrEqual(
            overlap - 1,
          );
        }
      }
      expect(tiles).toHaveLength(xs.length * ys.length);
      for (const t of tiles) {
        expect(t.x + t.size).toBeLessThanOrEqual(w);
        expect(t.y + t.size).toBeLessThanOrEqual(h);
      }
    }
  });

  it('never steps less than a quarter square, whatever the overlap', () => {
    expect(gridTiles(400, 100, 100, 1000).map(t => t.x)).toEqual([
      0, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300,
    ]);
  });
});

describe('faceTiles', () => {
  it('sizes pieces so a 10 %-wide face is ≥ 25 px in the detector’s 128 px', () => {
    for (const [w, h] of [
      [480, 270],
      [270, 480],
      [480, 480],
      [480, 360],
    ]) {
      const smallest = Math.min(...sizesOf(faceTiles(w, h)));
      expect((0.1 * w * 128) / smallest).toBeGreaterThanOrEqual(25);
    }
  });

  it('landscape 16:9: one size of piece, 3 × 2', () => {
    const tiles = faceTiles(480, 270);
    expect(sizesOf(tiles)).toEqual([236]);
    expect(tiles).toHaveLength(6);
  });

  it('portrait 9:16: 3 short-side squares and 6 × 3 small ones', () => {
    const tiles = faceTiles(270, 480);
    expect(sizesOf(tiles)).toEqual([270, 133]);
    expect(tiles.filter(t => t.size === 270)).toHaveLength(3);
    expect(tiles.filter(t => t.size === 133)).toHaveLength(18);
  });
});

describe('cropTile and faceFromTile', () => {
  const image: GreyImage = {
    width: 4,
    height: 2,
    rgba: Uint8ClampedArray.from({ length: 32 }, (_, i) => Math.trunc(i / 4)),
  };

  it('copies the tile’s pixels', () => {
    const tile = cropTile(image, { x: 2, y: 0, size: 2 });
    expect([tile.width, tile.height]).toEqual([2, 2]);
    // Pixels 2, 3 (row 0) and 6, 7 (row 1); the fake bytes are the index.
    expect(Array.from(tile.rgba).filter((_, i) => i % 4 === 0)).toEqual([
      2, 3, 6, 7,
    ]);
  });

  it('maps a face back into the whole picture', () => {
    const mapped = faceFromTile(
      face(0.5, 0.25, 0.25, 0.5, 0.4),
      { x: 210, y: 0, size: 270 },
      { width: 480, height: 270 },
    );
    expect(mapped.left).toBeCloseTo((210 + 135) / 480, 10);
    expect(mapped.top).toBeCloseTo(0.25, 10);
    expect(mapped.width).toBeCloseTo(67.5 / 480, 10);
    expect(mapped.height).toBeCloseTo(0.5, 10);
    expect(mapped.smile).toBe(0.4);
  });
});

describe('cutByTile', () => {
  const picture = { width: 480, height: 270 };
  const middle = { x: 105, y: 0, size: 270 };
  const left = { x: 0, y: 0, size: 270 };

  it('a face reaching an inner edge was cut by the tile', () => {
    // Seen in Chrome: a face at the middle tile's right edge (box to 1.02).
    expect(cutByTile(face(0.854, 0.46, 0.167, 0.18), middle, picture)).toBe(
      true,
    );
    expect(cutByTile(face(-0.085, 0.28, 0.41, 0.5), middle, picture)).toBe(
      true,
    );
    expect(cutByTile(face(0.4, 0.3, 0.2, 0.3), middle, picture)).toBe(false);
  });

  it('the picture’s own edges don’t count (faces can leave the frame)', () => {
    expect(cutByTile(face(-0.05, -0.05, 0.3, 0.3), left, picture)).toBe(false);
    expect(cutByTile(face(0.9, 0.2, 0.2, 0.3), left, picture)).toBe(true);
    expect(
      cutByTile(face(0.2, 0.8, 0.2, 0.3), { x: 0, y: 0, size: 270 }, picture),
    ).toBe(false); // bottom of the tile = bottom of the picture
  });
});

describe('mergeFaces', () => {
  it('keeps faces that are apart', () => {
    const faces = [face(0.1, 0.1, 0.2, 0.3), face(0.6, 0.4, 0.1, 0.2)];
    expect(mergeFaces(faces)).toEqual(faces);
  });

  it('a face found twice is kept once, with the larger box', () => {
    const small = face(0.7, 0.45, 0.09, 0.18, 0.7);
    const whole = face(0.703, 0.447, 0.1, 0.22, 0.95);
    expect(mergeFaces([small, whole])).toEqual([whole]);
    expect(mergeFaces([whole, small])).toEqual([whole]);
  });

  it('a face inside a bigger one counts as the same face', () => {
    const big = face(0.2, 0.2, 0.4, 0.5);
    expect(mergeFaces([face(0.35, 0.35, 0.05, 0.05), big])).toEqual([big]);
  });
});

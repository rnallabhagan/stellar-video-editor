import { MATCH_GRID_H, MATCH_GRID_W } from 'stellar-core/engine/frameMatch';
import { gridOf, matchFrameIn } from '../matchFrame';

const image = (
  w: number,
  h: number,
  colour: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = colour(x, y);
      out.set([r, g, b, 255], (y * w + x) * 4);
    }
  return out;
};

describe('match grid', () => {
  it('averages a picture into 16 × 9 cells', () => {
    const grid = gridOf(
      image(160, 90, () => [255, 0, 51]),
      160,
      90,
    );
    expect(grid).toHaveLength(MATCH_GRID_W * MATCH_GRID_H * 3);
    expect(grid.slice(0, 3)).toEqual([1, 0, 0.2]);
  });

  it('keeps left and right halves apart', () => {
    const grid = gridOf(
      image(160, 90, x => (x < 80 ? [0, 0, 0] : [255, 255, 255])),
      160,
      90,
    );
    expect(grid[0]).toBe(0); // top-left cell
    expect(grid[(MATCH_GRID_W - 1) * 3]).toBe(1); // top-right cell
  });

  it('fills every cell when the size doesn’t divide evenly', () => {
    const grid = gridOf(
      image(37, 23, () => [128, 128, 128]),
      37,
      23,
    );
    expect(grid.every(v => Math.abs(v - 128 / 255) < 1e-9)).toBe(true);
  });
});

describe('matchFrameIn', () => {
  it('refuses a search that ends before it starts', async () => {
    const blob = new Blob(['x']);
    await expect(
      matchFrameIn(blob, blob, {
        uriA: 'a',
        atSecA: 1,
        uriB: 'b',
        fromSec: 2,
        toSec: 1,
      }),
    ).rejects.toMatchObject({ code: 'E_RENDER' });
  });
});

import { uprightPoint } from 'stellar-core/engine/frame';
import { lumaFrame } from '../../luma';
import { uprightGreyImage } from '../uprightImage';

/** A 4 × 2 frame with one bright pixel at (x, y). */
function dot(x: number, y: number) {
  const pixels = new Uint8Array(8).fill(10);
  pixels[y * 4 + x] = 200;
  return lumaFrame(4, 2, pixels);
}

/** Where the bright pixel is in the upright picture. */
function brightAt(image: ReturnType<typeof uprightGreyImage>) {
  for (let i = 0; i < image.width * image.height; i += 1) {
    if (image.rgba[i * 4] === 200) {
      return { x: i % image.width, y: Math.trunc(i / image.width) };
    }
  }
  return null;
}

describe('uprightGreyImage', () => {
  it('copies luma into R, G and B with full alpha', () => {
    const image = uprightGreyImage(dot(1, 0), 0);
    expect([image.width, image.height]).toEqual([4, 2]);
    expect(Array.from(image.rgba.subarray(4, 8))).toEqual([200, 200, 200, 255]);
    expect(Array.from(image.rgba.subarray(0, 4))).toEqual([10, 10, 10, 255]);
  });

  it.each([0, 90, 180, 270])(
    'turns the frame upright like stellar-core uprightPoint (%i°)',
    rotation => {
      const sideways = rotation % 180 !== 0;
      for (const [x, y] of [
        [0, 0],
        [3, 0],
        [1, 1],
        [2, 1],
      ]) {
        const image = uprightGreyImage(dot(x, y), rotation);
        expect([image.width, image.height]).toEqual(sideways ? [2, 4] : [4, 2]);
        // The pixel centre, mapped by core's rule, lands in the same pixel.
        const p = uprightPoint((x + 0.5) / 4, (y + 0.5) / 2, rotation);
        expect(brightAt(image)).toEqual({
          x: Math.floor(p.x * image.width),
          y: Math.floor(p.y * image.height),
        });
      }
    },
  );

  it('treats −90 as 270 and 450 as 90', () => {
    expect(uprightGreyImage(dot(3, 0), -90)).toEqual(
      uprightGreyImage(dot(3, 0), 270),
    );
    expect(uprightGreyImage(dot(3, 0), 450)).toEqual(
      uprightGreyImage(dot(3, 0), 90),
    );
  });
});

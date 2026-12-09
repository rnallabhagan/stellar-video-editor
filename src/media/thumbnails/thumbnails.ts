import { ALL_FORMATS, CanvasSink, Input } from 'mediabunny';
import {
  applyRecipeToPixels,
  filterById,
} from 'stellar-core/catalog/looks/filters';
import { MediaError } from '../errors';
import { asMediaError, type MediaBlob } from '../probe/probe';
import { sourceOf } from '../remote/remoteMedia';
import { drawnPixels } from '../render/drawnLook';
import { DRAWN_FILTERS } from '../render/lookLut';

/** JPEG quality for stills: small enough to keep in a project record. */
const JPEG_QUALITY = 0.82;

/**
 * One frame of a video as a JPEG data URL (↔ Thumbnailer): decoded with
 * WebCodecs, turned upright, scaled to `maxWidth` wide. A data URL can be
 * stored with the project, so Recent edits still shows it after a reload.
 */
export async function thumbnailOf(
  file: MediaBlob,
  timeSec: number,
  maxWidth: number,
): Promise<string> {
  const input = new Input({
    source: sourceOf(file),
    formats: ALL_FORMATS,
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) {
      throw new MediaError('E_UNSUPPORTED_CODEC', 'The file has no video.');
    }
    if (!(await video.canDecode())) {
      throw new MediaError(
        'E_UNSUPPORTED_CODEC',
        'This browser can’t decode this video.',
      );
    }
    const width = Math.min(maxWidth, video.displayWidth);
    const sink = new CanvasSink(video, { width, fit: 'contain', poolSize: 0 });
    const start = await video.getFirstTimestamp();
    const frame =
      (await sink.getCanvas(Math.max(timeSec, start))) ??
      (await sink.getCanvas(start));
    if (!frame) throw new MediaError('E_DECODE', 'No frame at that time.');
    return await toDataUrl(frame.canvas);
  } catch (error) {
    throw asMediaError(error);
  } finally {
    input.dispose();
  }
}

async function toDataUrl(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<string> {
  if ('toDataURL' in canvas)
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const blob = await canvas.convertToBlob({
    type: 'image/jpeg',
    quality: JPEG_QUALITY,
  });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The last still's pixels: a swatch row runs every filter on one still. */
let base: { still: string; image: ImageData } | null = null;

async function pixelsOf(still: string): Promise<ImageData> {
  if (base?.still === still) return base.image;
  const bitmap = await createImageBitmap(await (await fetch(still)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new MediaError('E_RENDER', 'No 2D canvas.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  base = { still, image };
  return image;
}

/**
 * A still with a filter applied (filter swatches, ↔ getFilterThumbnail):
 * the recipe on every pixel of [still] (a data URL from `thumbnailOf`), at
 * full strength, as on the phone's swatches.
 */
export async function filterStillOf(
  still: string,
  filterId: string,
): Promise<string> {
  const filter = filterById(filterId);
  if (!filter) return still;
  const from = await pixelsOf(still);
  const image = new ImageData(
    new Uint8ClampedArray(from.data),
    from.width,
    from.height,
  );
  const drawn = (DRAWN_FILTERS as readonly string[]).indexOf(filterId) + 1;
  if (drawn > 0) drawnPixels(image.data, image.width, image.height, drawn);
  else applyRecipeToPixels(image.data, filter.recipe);
  const canvas = new OffscreenCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new MediaError('E_RENDER', 'No 2D canvas.');
  ctx.putImageData(image, 0, 0);
  return toDataUrl(canvas);
}

import { ALL_FORMATS, CanvasSink, Input } from 'mediabunny';
import { applyRecipe, filterById } from 'stellar-core/catalog/looks/filters';
import { MediaError } from '../errors';
import { asMediaError, type MediaBlob } from '../probe/probe';
import { sourceOf } from '../remote/remoteMedia';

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
  const bitmap = await createImageBitmap(await (await fetch(still)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new MediaError('E_RENDER', 'No 2D canvas.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = applyRecipe(
      [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255],
      filter.recipe,
    );
    px[i] = r * 255;
    px[i + 1] = g * 255;
    px[i + 2] = b * 255;
  }
  ctx.putImageData(image, 0, 0);
  return toDataUrl(canvas);
}

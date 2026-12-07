import {
  ALL_FORMATS,
  BlobSource,
  Input,
  UnsupportedInputFormatError,
  type InputVideoTrack,
} from 'mediabunny';
import type { ProbeResult } from 'stellar-core/types/media';
import { MediaError } from '../errors';

/** A file to read: a File (name, date) or a plain Blob. */
export type MediaBlob = Blob & { name?: string; lastModified?: number };

/** Packets sampled to estimate the frame rate (enough for a steady value). */
const RATE_SAMPLE = 60;

/**
 * Duration, size, rotation, frame rate and dates of a video: the browser's
 * Prober (↔ Prober.kt / Prober.swift). Reads only the container (no
 * decoding), so it's fast and works for any format Mediabunny can open.
 *
 * Like the phone, width and height are the stored (unrotated) size and
 * `rotation` is the clockwise turn from the file's metadata.
 */
export async function probeBlob(file: MediaBlob): Promise<ProbeResult> {
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) {
      throw new MediaError('E_UNSUPPORTED_CODEC', 'The file has no video.');
    }
    const [durationSec, rotation, frameRate, createdAtMs] = await Promise.all([
      input.computeDuration(),
      video.getRotation(),
      frameRateOf(video),
      createdAt(input),
    ]);
    return {
      durationSec,
      width: video.codedWidth,
      height: video.codedHeight,
      rotation,
      createdAtMs,
      sizeBytes: file.size,
      lastModifiedMs: file.lastModified ?? null,
      displayName: file.name ?? null,
      frameRate,
    };
  } catch (error) {
    throw asMediaError(error);
  } finally {
    input.dispose();
  }
}

/** Frames per second, rounded to 0.01; null if the file doesn't say. */
async function frameRateOf(video: InputVideoTrack): Promise<number | null> {
  const stats = await video.computePacketStats(RATE_SAMPLE);
  const rate = stats.averagePacketRate;
  return Number.isFinite(rate) && rate > 0
    ? Math.round(rate * 100) / 100
    : null;
}

/**
 * When the video was filmed: the container's creation time (the MP4/MOV
 * movie header, which Android and iOS read too), else its date tag.
 */
async function createdAt(input: Input): Promise<number | null> {
  const tags = await input.getMetadataTags();
  const time = (tags.creationTime ?? tags.date)?.getTime();
  // Unset headers hold 0 (1904/1970): not a real filming date.
  return time !== undefined && Number.isFinite(time) && time > 0 ? time : null;
}

/** Any failure as the contract's codes: unreadable formats vs. broken reads. */
export function asMediaError(error: unknown): MediaError {
  if (error instanceof MediaError) return error;
  if (error instanceof UnsupportedInputFormatError) {
    return new MediaError(
      'E_UNSUPPORTED_CODEC',
      'This isn’t a video the browser can read.',
      error,
    );
  }
  return new MediaError('E_DECODE', 'The video couldn’t be read.', error);
}

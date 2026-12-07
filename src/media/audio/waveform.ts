import { ALL_FORMATS, AudioBufferSink, Input } from 'mediabunny';
import { asMediaError, type MediaBlob } from '../probe/probe';
import { sourceOf } from '../remote/remoteMedia';

/** Loudness values per second of sound (one bar every 1.7 px at the widest zoom). */
export const WAVEFORM_PER_SEC = 20;

/**
 * Sums of squares and sample counts per bucket, filled a block of sound at
 * a time (a song arrives in many small buffers).
 */
export type WaveformSums = { squares: Float64Array; counts: Uint32Array };

export function emptySums(buckets: number): WaveformSums {
  return {
    squares: new Float64Array(buckets),
    counts: new Uint32Array(buckets),
  };
}

/**
 * Adds one block of sound to [sums]: [channels] start at source second
 * [startSec]; bucket 0 starts at [fromSec], each [bucketSec] long. Samples
 * outside the buckets are ignored; channels are averaged (mono).
 */
export function addBlock(
  sums: WaveformSums,
  channels: readonly Float32Array[],
  sampleRate: number,
  startSec: number,
  fromSec: number,
  bucketSec: number,
): void {
  const frames = channels[0]?.length ?? 0;
  const buckets = sums.counts.length;
  const n = channels.length;
  for (let f = 0; f < frames; f++) {
    const bucket = Math.floor(
      (startSec + f / sampleRate - fromSec) / bucketSec,
    );
    if (bucket < 0) continue;
    if (bucket >= buckets) break;
    let mono = 0;
    for (let c = 0; c < n; c++) mono += channels[c][f];
    mono /= n;
    sums.squares[bucket] += mono * mono;
    sums.counts[bucket] += 1;
  }
}

/** RMS per bucket (0 where there was no sound). */
export function rmsOf(sums: WaveformSums): number[] {
  return Array.from(sums.squares, (sq, i) =>
    sums.counts[i] > 0 ? Math.sqrt(sq / sums.counts[i]) : 0,
  );
}

/**
 * How loud [file] is from source second [fromSec] to [toSec]: RMS every
 * 1/[perSec] s, linear 0–1 (the timeline's music lane draws it). Decoded
 * with WebCodecs; a file without sound gives zeros.
 */
export async function waveformOf(
  file: MediaBlob,
  fromSec: number,
  toSec: number,
  perSec: number = WAVEFORM_PER_SEC,
): Promise<number[]> {
  const buckets = Math.max(0, Math.ceil((toSec - fromSec) * perSec));
  const sums = emptySums(buckets);
  const input = new Input({
    source: sourceOf(file),
    formats: ALL_FORMATS,
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return rmsOf(sums);
    const sink = new AudioBufferSink(track);
    for await (const { buffer, timestamp } of sink.buffers(fromSec, toSec)) {
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
        buffer.getChannelData(c),
      );
      addBlock(
        sums,
        channels,
        buffer.sampleRate,
        timestamp,
        fromSec,
        1 / perSec,
      );
    }
    return rmsOf(sums);
  } catch (error) {
    throw asMediaError(error);
  } finally {
    input.dispose();
  }
}

import type { ClipSignals } from '../../types/signals';

/** Sample times 0, 1/fps, 2/fps … below durationSec. */
export function times(durationSec: number, fps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i * (1 / fps) < durationSec; i++) out.push(i / fps);
  return out;
}

/** f(t) sampled at the given times. */
export const series = (ts: number[], f: (t: number) => number): number[] =>
  ts.map(f);

/**
 * A plausible clip: 1 fps frames and faces, 0.5 s audio windows, all
 * signals flat unless overridden. Pass functions of time for shapes.
 */
export function makeSignals(
  opts: {
    uri?: string;
    durationSec?: number;
    createdAtMs?: number | null;
    motion?: (t: number) => number;
    blur?: (t: number) => number;
    brightness?: (t: number) => number;
    clipped?: (t: number) => number;
    rms?: (t: number) => number;
    peak?: (t: number) => number;
    faceCount?: (t: number) => number;
    faceArea?: (t: number) => number;
    smile?: (t: number) => number;
    sceneCuts?: number[];
    hasAudio?: boolean;
  } = {},
): ClipSignals {
  const durationSec = opts.durationSec ?? 20;
  const frameTimes = times(durationSec, 1);
  const audioTimes = times(durationSec, 2);
  const hasAudio = opts.hasAudio ?? true;
  return {
    analyzerVersion: 3,
    uri: opts.uri ?? 'content://clip',
    durationSec,
    width: 1920,
    height: 1080,
    rotation: 0,
    createdAtMs: opts.createdAtMs ?? 0,
    frameTimes,
    motion: series(frameTimes, opts.motion ?? (() => 0.05)),
    blur: series(frameTimes, opts.blur ?? (() => 500)),
    brightness: series(frameTimes, opts.brightness ?? (() => 120)),
    clipped: series(frameTimes, opts.clipped ?? (() => 0.02)),
    sceneCuts: opts.sceneCuts ?? [],
    faceTimes: frameTimes,
    faceCount: series(frameTimes, opts.faceCount ?? (() => 0)),
    faceArea: series(frameTimes, opts.faceArea ?? (() => 0)),
    smile: series(frameTimes, opts.smile ?? (() => -1)),
    audioTimes: hasAudio ? audioTimes : [],
    rms: hasAudio ? series(audioTimes, opts.rms ?? (() => 0.1)) : [],
    peak: hasAudio ? series(audioTimes, opts.peak ?? (() => 0.3)) : [],
    hasAudio,
  };
}

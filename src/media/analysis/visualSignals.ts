import { uprightPoint } from 'stellar-core/engine/frame';
import type { LumaFrame } from './luma';

/**
 * Per-frame visual measurements (CLAUDE.md §8), raw; the same maths as
 * Android VisualSignals.kt and iOS Core/VisualSignals.swift.
 */

export const HISTOGRAM_BINS = 32;
const DARK_CLIP = 16;
const BRIGHT_CLIP = 240;
/** Changes smaller than this are sensor noise and don't move the centroid. */
export const MOTION_NOISE = 12;
export const SCENE_CUT_THRESHOLD = 0.5;

function sameSize(a: LumaFrame, b: LumaFrame): void {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error('Frame sizes differ');
  }
}

/** Mean absolute luma change per pixel, 0–1. */
export function motion(previous: LumaFrame, current: LumaFrame): number {
  sameSize(previous, current);
  const a = previous.pixels;
  const b = current.pixels;
  let sum = 0;
  for (let i = 0; i < b.length; i += 1) sum += Math.abs(b[i] - a[i]);
  return sum / b.length / 255;
}

/**
 * Where the picture changed: centroid of the per-pixel brightness change,
 * 0–1 of the UPRIGHT frame (turned [rotation] degrees clockwise);
 * (−1, −1) when nothing changed. Centres Fill crops (Phase 13).
 */
export function motionCentroid(
  previous: LumaFrame,
  current: LumaFrame,
  rotation: number,
): { x: number; y: number } {
  sameSize(previous, current);
  const { width, height } = current;
  const a = previous.pixels;
  const b = current.pixels;
  let sum = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const d = Math.abs(b[i] - a[i]);
      if (d < MOTION_NOISE) continue;
      sum += d;
      sx += d * (x + 0.5);
      sy += d * (y + 0.5);
    }
  }
  if (sum === 0) return { x: -1, y: -1 };
  return uprightPoint(sx / sum / width, sy / sum / height, rotation);
}

/** Variance of the 4-neighbour Laplacian, border pixels skipped. */
export function blur(f: LumaFrame): number {
  const { width: w, height: h, pixels: p } = f;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const l = p[i - 1] + p[i + 1] + p[i - w] + p[i + w] - 4 * p[i];
      sum += l;
      sumSquares += l * l;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSquares / count - mean * mean;
}

/** Mean brightness, 0–255. */
export function brightness(f: LumaFrame): number {
  let sum = 0;
  for (const v of f.pixels) sum += v;
  return sum / f.pixels.length;
}

/** Fraction of pixels < 16 or > 240. */
export function clipped(f: LumaFrame): number {
  let count = 0;
  for (const v of f.pixels) if (v < DARK_CLIP || v > BRIGHT_CLIP) count += 1;
  return count / f.pixels.length;
}

/** 32-bin histogram; the bins sum to 1. */
export function histogram(f: LumaFrame): number[] {
  const bins = new Array<number>(HISTOGRAM_BINS).fill(0);
  const binWidth = 256 / HISTOGRAM_BINS;
  for (const v of f.pixels) bins[Math.trunc(v / binWidth)] += 1;
  return bins.map(b => b / f.pixels.length);
}

/** L1 distance between two normalised histograms, 0–2. */
export function histogramDistance(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error('Histogram sizes differ');
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum;
}

/** Collects visual signals frame by frame (↔ VisualTrack, Kotlin + Swift). */
export class VisualTrack {
  readonly frameTimes: number[] = [];
  readonly motion: number[] = [];
  readonly motionX: number[] = [];
  readonly motionY: number[] = [];
  readonly blur: number[] = [];
  readonly brightness: number[] = [];
  readonly clipped: number[] = [];
  readonly sceneCuts: number[] = [];
  private previous: LumaFrame | null = null;
  private previousHistogram: number[] | null = null;

  /** [rotation]: clockwise degrees that turn the stored frames upright. */
  constructor(private readonly rotation = 0) {}

  add(timeSec: number, frame: LumaFrame): void {
    const hist = histogram(frame);
    const prev = this.previous;
    this.frameTimes.push(timeSec);
    if (prev && prev.width === frame.width && prev.height === frame.height) {
      this.motion.push(motion(prev, frame));
      const c = motionCentroid(prev, frame, this.rotation);
      this.motionX.push(c.x);
      this.motionY.push(c.y);
    } else {
      this.motion.push(0);
      this.motionX.push(-1);
      this.motionY.push(-1);
    }
    this.blur.push(blur(frame));
    this.brightness.push(brightness(frame));
    this.clipped.push(clipped(frame));
    if (
      this.previousHistogram &&
      histogramDistance(this.previousHistogram, hist) > SCENE_CUT_THRESHOLD
    ) {
      this.sceneCuts.push(timeSec);
    }
    this.previous = frame;
    this.previousHistogram = hist;
  }
}

/**
 * Keeps a frame every 1/fps of decoded presentation time (iOS FrameSpacing,
 * Android full-decode rule).
 */
export class FrameSpacing {
  readonly intervalSec: number;
  private nextSec = 0;

  constructor(fps: number) {
    this.intervalSec = 1 / Math.max(0.01, fps);
  }

  /** True when the frame at [timeSec] should be kept. */
  keep(timeSec: number): boolean {
    if (timeSec + 1e-6 < this.nextSec) return false;
    while (this.nextSec <= timeSec + 1e-6) this.nextSec += this.intervalSec;
    return true;
  }
}

/** Rounded to 4 decimals, like the phone (keeps the cached JSON small). */
export function round4(values: readonly number[]): number[] {
  return values.map(v => Math.round(v * 10_000) / 10_000);
}

import { MagnitudeFft } from './fft';

/**
 * Beat tracking for any song, after D. Ellis, "Beat Tracking by Dynamic
 * Programming" (2007), the same method that made the bundled songs'
 * grids:
 *   1. onset envelope = spectral flux (how much louder each frame got)
 *   2. tempo = strongest autocorrelation lag, biased toward ~120 BPM
 *   3. beats = dynamic programming: land on onsets, keep spacing steady
 *   4. downbeats = every 4th beat, phase with the most bass (kick) energy
 * The envelope is built a block of sound at a time ([OnsetTracker]), so a
 * song is never held decoded in memory: only a few numbers per 12 ms.
 */

/** Sound is analysed as mono at this rate. */
export const BEAT_RATE = 22050;
export const FRAME = 1024;
export const HOP = 256;
const MIN_BPM = 60;
const MAX_BPM = 200;
const PREFERRED_BPM = 120;
/** How strongly beats keep an even spacing (Ellis's "tightness"). */
const TIGHTNESS = 100;
/** Bass band for downbeat detection, Hz. */
const BASS_MAX_HZ = 200;
/** Shorter than this, there's too little to find a tempo in. */
const MIN_SECONDS = 6;

/** Numbers that grow a block at a time, without a JS array per value. */
class Growing {
  private data = new Float64Array(4096);
  length = 0;

  push(value: number): void {
    if (this.length === this.data.length) {
      const bigger = new Float64Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[this.length++] = value;
  }

  values(): Float64Array {
    return this.data.slice(0, this.length);
  }
}

export type Envelopes = {
  /** Onset strength per hop, all frequencies. */
  full: Float64Array;
  /** Onset strength per hop, bass only (kicks). */
  bass: Float64Array;
  /** Loudness (RMS, 0–1) per whole second. */
  loudness: number[];
  /** Seconds of sound seen. */
  durationSec: number;
};

/**
 * Builds the onset envelopes from mono samples at [BEAT_RATE], given a
 * block at a time. Holds at most one frame of sound between blocks.
 */
export class OnsetTracker {
  /** False: loudness only (the beats are known), no spectra. */
  constructor(private readonly onsets = true) {}

  private readonly fft = new MagnitudeFft(FRAME);
  private readonly window = hann(FRAME);
  private readonly bassBins = Math.max(
    1,
    Math.round((BASS_MAX_HZ * FRAME) / BEAT_RATE),
  );
  private readonly frame = new Float64Array(FRAME);
  private mags: Float64Array = new Float64Array(FRAME / 2 + 1);
  private prev: Float64Array | null = null;
  private pending = new Float32Array(FRAME * 8);
  private pendingLength = 0;
  private readonly full = new Growing();
  private readonly bass = new Growing();
  private readonly loudness: number[] = [];
  private secondSquares = 0;
  private secondCount = 0;
  private samples = 0;

  push(mono: Float32Array): void {
    this.samples += mono.length;
    for (let i = 0; i < mono.length; i++) {
      this.secondSquares += mono[i] * mono[i];
      if (++this.secondCount === BEAT_RATE) this.closeSecond();
    }
    if (!this.onsets) return;
    const needed = this.pendingLength + mono.length;
    if (needed > this.pending.length) {
      const bigger = new Float32Array(
        Math.max(needed, this.pending.length * 2),
      );
      bigger.set(this.pending.subarray(0, this.pendingLength));
      this.pending = bigger;
    }
    this.pending.set(mono, this.pendingLength);
    this.pendingLength = needed;
    let at = 0;
    for (; at + FRAME <= this.pendingLength; at += HOP) this.addFrame(at);
    this.pending.copyWithin(0, at, this.pendingLength);
    this.pendingLength -= at;
  }

  finish(): Envelopes {
    if (this.secondCount >= BEAT_RATE / 4) this.closeSecond();
    return {
      full: normalize(this.full.values()),
      bass: normalize(this.bass.values()),
      loudness: this.loudness,
      durationSec: this.samples / BEAT_RATE,
    };
  }

  private closeSecond(): void {
    this.loudness.push(
      Math.min(1, Math.sqrt(this.secondSquares / this.secondCount)),
    );
    this.secondSquares = 0;
    this.secondCount = 0;
  }

  private addFrame(at: number): void {
    const { frame, window, pending, mags } = this;
    for (let i = 0; i < FRAME; i++) frame[i] = pending[at + i] * window[i];
    this.fft.magnitudes(frame, mags);
    // Log compression so quiet and loud passages both register.
    for (let k = 0; k < mags.length; k++) mags[k] = Math.log1p(1000 * mags[k]);
    const prev = this.prev;
    let sum = 0;
    let bassSum = 0;
    if (prev) {
      for (let k = 1; k < mags.length; k++) {
        const rise = mags[k] - prev[k];
        if (rise <= 0) continue;
        sum += rise;
        if (k <= this.bassBins) bassSum += rise;
      }
    }
    this.full.push(sum);
    this.bass.push(bassSum);
    // Swap: this frame's spectrum is the next one's "previous".
    this.mags = prev ?? new Float64Array(mags.length);
    this.prev = mags;
  }
}

/** Beat period in hops (fractional), from the onset autocorrelation. */
export function estimatePeriod(env: Float64Array): number {
  const hopsPerSec = BEAT_RATE / HOP;
  const minLag = Math.floor((60 / MAX_BPM) * hopsPerSec);
  const maxLag = Math.ceil((60 / MIN_BPM) * hopsPerSec);
  const score = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    const bpm = (60 * hopsPerSec) / lag;
    // Log-Gaussian tempo prior, one octave wide, centred on 120 BPM.
    const octaves = Math.log2(bpm / PREFERRED_BPM);
    score[lag] = autocorrelation(env, lag) * Math.exp(-0.5 * octaves * octaves);
  }
  let best = minLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (score[lag] > score[best]) best = lag;
  }
  // Parabolic interpolation for sub-hop accuracy.
  const a = best > minLag ? score[best - 1] : score[best];
  const b = score[best];
  const c = score[best + 1];
  const denom = a - 2 * b + c;
  return denom === 0 ? best : best + (0.5 * (a - c)) / denom;
}

/** Beat positions (hop indices) by dynamic programming. */
export function trackBeats(env: Float64Array, period: number): number[] {
  const n = env.length;
  if (n === 0) return [];
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const near = Math.max(1, Math.round(period / 2));
  const far = Math.round(period * 2);
  // The spacing penalty depends only on the gap: work it out once.
  const penalty = new Float64Array(far + 1);
  for (let gap = near; gap <= far; gap++) {
    const off = Math.log(gap / period);
    penalty[gap] = TIGHTNESS * off * off;
  }

  for (let t = 0; t < n; t++) {
    let bestPrev = -1;
    let bestVal = 0; // starting a new chain here is allowed
    for (let prev = Math.max(0, t - far); prev <= t - near; prev++) {
      const val = score[prev] - penalty[t - prev];
      if (val > bestVal) {
        bestVal = val;
        bestPrev = prev;
      }
    }
    score[t] = env[t] + bestVal;
    back[t] = bestPrev;
  }

  // Best end point within the last beat period, then follow the links back.
  let t = n - 1;
  for (let i = Math.max(0, n - Math.ceil(period)); i < n; i++) {
    if (score[i] > score[t]) t = i;
  }
  const beats: number[] = [];
  for (; t >= 0; t = back[t]) beats.push(t);
  return beats.reverse();
}

/** Every 4th beat, starting at the phase with the most bass onset energy. */
export function pickDownbeats(
  beatHops: readonly number[],
  bass: Float64Array,
  beatsPerBar = 4,
): number[] {
  const energy = new Float64Array(beatsPerBar);
  beatHops.forEach((hop, i) => {
    let peak = 0;
    for (let d = -2; d <= 2; d++) peak = Math.max(peak, bass[hop + d] ?? 0);
    energy[i % beatsPerBar] += peak;
  });
  let phase = 0;
  for (let p = 1; p < beatsPerBar; p++)
    if (energy[p] > energy[phase]) phase = p;
  return beatHops.filter((_, i) => i % beatsPerBar === phase);
}

/**
 * How sure the grid is, 0–1: how strongly the onsets repeat one beat
 * later (their correlation with themselves at the beat period). Songs
 * with a steady pulse correlate at 0.4 or more; speech, ambient pads,
 * noise and random hits at about 0.03 or less.
 */
export function beatConfidence(env: Float64Array, period: number): number {
  if (env.length < period * 8) return 0;
  const repeat = correlation(env, Math.round(period));
  return clamp01((repeat - NO_PULSE) / (FULL_PULSE - NO_PULSE));
}

/** Correlation at the beat period that means no pulse, and a sure one. */
const NO_PULSE = 0.05;
const FULL_PULSE = 0.35;

/** Below this confidence, cuts don't follow the grid. */
export const MIN_BEAT_CONFIDENCE = 0.3;

export type BeatGridResult = {
  bpm: number;
  /** Every beat, seconds, ascending. */
  beats: number[];
  /** Beats that start a bar (a subset of `beats`). */
  downbeats: number[];
  durationSec: number;
  /** 0–1: how steady a pulse was found (see [beatConfidence]). */
  confidence: number;
  /** Loudness (RMS, 0–1) per whole second. */
  loudness: number[];
};

/** The grid of a song, from its envelopes. */
export function gridFromEnvelopes(envelopes: Envelopes): BeatGridResult {
  const { full, bass, loudness } = envelopes;
  const durationSec = round3(envelopes.durationSec);
  if (envelopes.durationSec < MIN_SECONDS) {
    return {
      bpm: 0,
      beats: [],
      downbeats: [],
      durationSec,
      confidence: 0,
      loudness,
    };
  }
  const period = estimatePeriod(full);
  const beatHops = trackBeats(full, period);
  const toSec = (hop: number): number =>
    round3((hop * HOP + FRAME / 2) / BEAT_RATE);
  return {
    bpm: Math.round(((60 * BEAT_RATE) / HOP / period) * 10) / 10,
    beats: beatHops.map(toSec),
    downbeats: pickDownbeats(beatHops, bass).map(toSec),
    durationSec,
    confidence: Math.round(beatConfidence(full, period) * 100) / 100,
    loudness,
  };
}

/** Whole analysis of mono samples at [BEAT_RATE] already in memory. */
export function analyzeBeats(mono: Float32Array): BeatGridResult {
  const tracker = new OnsetTracker();
  tracker.push(mono);
  return gridFromEnvelopes(tracker.finish());
}

function autocorrelation(env: Float64Array, lag: number): number {
  let sum = 0;
  for (let i = lag; i < env.length; i++) sum += env[i] * env[i - lag];
  return sum;
}

/** Pearson correlation of [env] with itself [lag] hops later. */
function correlation(env: Float64Array, lag: number): number {
  const n = env.length - lag;
  if (n <= 1) return 0;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < n; i++) {
    sa += env[i];
    sb += env[i + lag];
  }
  const ma = sa / n;
  const mb = sb / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    const a = env[i] - ma;
    const b = env[i + lag] - mb;
    cov += a * b;
    va += a * a;
    vb += b * b;
  }
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
}

function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++)
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** Remove slow trends, keep positive parts, scale to unit std. */
function normalize(env: Float64Array): Float64Array {
  const n = env.length;
  const out = new Float64Array(n);
  const half = 16; // ~0.19 s at 22.05 kHz / 256
  // Running sums give each local mean in constant time.
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + env[i];
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, i - half);
    const to = Math.min(n - 1, i + half);
    const local = (prefix[to + 1] - prefix[from]) / (to - from + 1);
    out[i] = Math.max(0, env[i] - local);
    sumSq += out[i] * out[i];
  }
  const std = Math.sqrt(sumSq / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) out[i] /= std;
  return out;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  BEAT_RATE,
  OnsetTracker,
  analyzeBeats,
  gridFromEnvelopes,
} from '../beatTrack';
import { MIN_BEAT_CONFIDENCE } from 'stellar-core/types/music';

const SR = BEAT_RATE;

function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

/**
 * Synthetic drum track: a noisy click on every beat, plus a 60 Hz kick on
 * the first beat of each bar, starting at [offsetSec].
 */
function clickTrack(bpm: number, seconds: number, offsetSec = 0): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  const noise = random(1);
  const beatSec = 60 / bpm;
  for (let b = 0; offsetSec + b * beatSec < seconds; b++) {
    const start = Math.round((offsetSec + b * beatSec) * SR);
    for (let i = 0; i < 0.02 * SR && start + i < out.length; i++) {
      out[start + i] += 0.6 * noise() * Math.exp(-i / (0.004 * SR));
    }
    if (b % 4 === 0) {
      for (let i = 0; i < 0.08 * SR && start + i < out.length; i++) {
        out[start + i] +=
          0.8 *
          Math.sin((2 * Math.PI * 60 * i) / SR) *
          Math.exp(-i / (0.03 * SR));
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += 0.01 * noise();
  return out;
}

function noise(seconds: number): Float32Array {
  const next = random(7);
  return Float32Array.from({ length: seconds * SR }, () => next() * 0.5);
}

/** Hits at random times: onsets, but no pulse (like speech). */
function randomHits(seconds: number): Float32Array {
  const out = noise(seconds).map(v => v * 0.02);
  const next = random(11);
  for (let t = 0.1; ; t += 0.1 + (next() + 0.5) * 0.9) {
    const at = Math.round(t * SR);
    if (at >= out.length) break;
    for (let i = 0; i < 300 && at + i < out.length; i++) {
      out[at + i] += Math.sin(i * 0.7) * Math.exp(-i / 60) * 0.7;
    }
  }
  return out;
}

/** F-measure of [found] beats against [truth], each within [tol] seconds. */
function fMeasure(found: number[], truth: number[], tol = 0.07): number {
  let hits = 0;
  let j = 0;
  for (const t of truth) {
    while (j < found.length && found[j] < t - tol) j++;
    if (j < found.length && Math.abs(found[j] - t) <= tol) {
      hits++;
      j++;
    }
  }
  const precision = hits / Math.max(1, found.length);
  const recall = hits / Math.max(1, truth.length);
  return precision + recall
    ? (2 * precision * recall) / (precision + recall)
    : 0;
}

describe('analyzeBeats', () => {
  it.each([96, 120, 128])('finds %p BPM', bpm => {
    const result = analyzeBeats(clickTrack(bpm, 30));
    expect(Math.abs(result.bpm - bpm)).toBeLessThan(1.5);
  });

  it('places beats within 30 ms of the clicks, downbeats on the kicks', () => {
    const offset = 0.25;
    const { beats, downbeats } = analyzeBeats(clickTrack(120, 30, offset));
    const middle = beats.filter(t => t > 2 && t < 28);
    expect(middle.length).toBeGreaterThan(40);
    for (const t of middle) {
      const phase = (t - offset) / 0.5;
      expect(Math.abs(phase - Math.round(phase)) * 0.5).toBeLessThan(0.03);
    }
    for (const t of downbeats.filter(d => d > 2 && d < 28)) {
      const bar = (t - offset) / 2;
      expect(Math.abs(bar - Math.round(bar)) * 2).toBeLessThan(0.03);
    }
  });

  it('is sure of a steady pulse and unsure of noise and random hits', () => {
    expect(analyzeBeats(clickTrack(120, 30)).confidence).toBeGreaterThan(0.9);
    expect(analyzeBeats(noise(30)).confidence).toBeLessThan(
      MIN_BEAT_CONFIDENCE,
    );
    expect(analyzeBeats(randomHits(30)).confidence).toBeLessThan(
      MIN_BEAT_CONFIDENCE,
    );
  });

  it('gives no grid for a few seconds of sound', () => {
    const result = analyzeBeats(clickTrack(120, 4));
    expect(result.beats).toEqual([]);
    expect(result.confidence).toBe(0);
    expect(result.durationSec).toBeCloseTo(4, 3);
  });

  it('measures loudness per second', () => {
    const half = new Float32Array(3 * SR);
    half.fill(0.5, SR, 2 * SR);
    expect(analyzeBeats(half).loudness).toEqual([0, 0.5, 0]);
  });
});

describe('OnsetTracker', () => {
  it('block by block gives the same grid as all at once', () => {
    const song = clickTrack(110, 20, 0.1);
    const blocks = new OnsetTracker();
    for (let at = 0; at < song.length; at += 1777) {
      blocks.push(song.subarray(at, at + 1777));
    }
    expect(gridFromEnvelopes(blocks.finish())).toEqual(analyzeBeats(song));
  });

  it('without onsets, measures loudness only', () => {
    const tracker = new OnsetTracker(false);
    tracker.push(clickTrack(120, 10));
    const envelopes = tracker.finish();
    expect(envelopes.full.length).toBe(0);
    expect(envelopes.loudness).toHaveLength(10);
  });

  it('a 4-minute song takes well under 3 s', () => {
    const song = clickTrack(124, 240);
    const started = performance.now();
    const tracker = new OnsetTracker();
    for (let at = 0; at < song.length; at += 4096) {
      tracker.push(song.subarray(at, at + 4096));
    }
    gridFromEnvelopes(tracker.finish());
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

/*
 * The bundled songs' grids were made with this same method, so these
 * checks mostly catch the port drifting from it; they don't prove the
 * method is right for every song.
 */
const MUSIC = join(__dirname, '../../../../public-assets/music');
const GRIDS = join(__dirname, '../../../core/catalog/music/grids');
const hasFfmpeg = ((): boolean => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasFfmpeg)('the bundled songs (decoded with ffmpeg)', () => {
  const songs = readdirSync(GRIDS).map(name => name.replace('.json', ''));

  it.each(songs)('%s: beats and tempo match its grid', id => {
    const pcm = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', join(MUSIC, `${id}.m4a`)].concat([
        '-ac',
        '1',
        '-ar',
        String(SR),
        '-f',
        'f32le',
        '-',
      ]),
      { maxBuffer: 64 * 1024 * 1024 },
    );
    const samples = new Float32Array(
      pcm.buffer,
      pcm.byteOffset,
      pcm.length / 4,
    );
    const truth = JSON.parse(
      readFileSync(join(GRIDS, `${id}.json`), 'utf8'),
    ) as {
      bpm: number;
      beats: number[];
    };
    const result = analyzeBeats(samples);
    expect(fMeasure(result.beats, truth.beats)).toBeGreaterThanOrEqual(0.85);
    expect(Math.abs(result.bpm - truth.bpm) / truth.bpm).toBeLessThan(0.02);
    expect(result.confidence).toBeGreaterThanOrEqual(MIN_BEAT_CONFIDENCE);
  });
});

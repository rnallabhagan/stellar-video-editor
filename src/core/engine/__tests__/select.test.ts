import { makeSignals } from '../__fixtures__/signals';
import { PRESETS } from '../presets';
import { scoreClip } from '../score';
import {
  avoidCut,
  capsPerSource,
  MIN_SCORE,
  peakTime,
  selectMoments,
  slotsFor,
  SUPPRESS_SEC,
} from '../select';
import type { ScoredClip } from '../../types/engine';
import type { ClipSignals } from '../../types/signals';

const action = PRESETS.action; // 2.5 s clips
const scored = (s: ClipSignals): ScoredClip => ({
  signals: s,
  windows: scoreClip(s, action),
});

/** A clip with sharp-ish varied frames and motion bursts at [bursts]. */
const busyClip = (
  uri: string,
  durationSec: number,
  bursts: number[],
  createdAtMs = 0,
) =>
  makeSignals({
    uri,
    durationSec,
    createdAtMs,
    motion: t => (bursts.some(b => Math.abs(t - b) <= 1) ? 0.6 : 0.03),
    blur: t => 400 + (t % 4) * 40,
  });

describe('slotsFor / capsPerSource', () => {
  it('rounds target ÷ clip length', () => {
    expect(slotsFor(30, action)).toBe(12);
    expect(slotsFor(15, PRESETS.scenic)).toBe(4); // 3.75 → 4
  });
  it("shares 1.5 × slots out by each video's good footage, at least 1", () => {
    expect(capsPerSource(12, Array(6).fill(5))).toEqual(Array(6).fill(3));
    expect(capsPerSource(12, [1])).toEqual([18]);
    expect(capsPerSource(12, [30, 10, 0.5])).toEqual([14, 5, 1]);
    expect(capsPerSource(12, [0, 0])).toEqual([1, 1]);
  });
});

describe('selectMoments', () => {
  it('never picks two moments of one video closer than 4 s', () => {
    const s = busyClip('a', 120, [10, 13, 30, 50, 70, 90, 110]);
    const { picks } = selectMoments([scored(s)], action, 30);
    const starts = picks.map(p => p.startSec).sort((x, y) => x - y);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(
        SUPPRESS_SEC - 1, // may shift up to a cut; no cuts here
      );
    }
  });

  it('spreads picks across sources (per-source cap)', () => {
    const clips = Array.from({ length: 6 }, (_, i) =>
      scored(busyClip(`c${i}`, 120, [10, 30, 50, 70, 90, 110])),
    );
    const { picks } = selectMoments(clips, action, 30); // 12 slots, cap 3
    const perSource = new Map<string, number>();
    picks.forEach(p => perSource.set(p.uri, (perSource.get(p.uri) ?? 0) + 1));
    expect(picks).toHaveLength(12);
    expect(Math.max(...perSource.values())).toBeLessThanOrEqual(3);
  });

  it('a long, lively video gives several moments; a short one gives one', () => {
    const long = busyClip('long', 60, [5, 12, 20, 28, 36, 44, 52]);
    const short = busyClip('short', 6, [3], 1);
    const { picks } = selectMoments([scored(long), scored(short)], action, 30);
    const from = (uri: string) => picks.filter(p => p.uri === uri).length;
    expect(from('long')).toBeGreaterThanOrEqual(8);
    expect(from('short')).toBeLessThanOrEqual(1);
  });

  it('a dull video gives only its one best moment (the user picked it)', () => {
    const dull = makeSignals({
      durationSec: 60,
      blur: () => 5, // blurry everywhere → heavy penalty
      brightness: () => 20, // dark everywhere
      motion: () => 0,
      rms: () => 0,
      peak: () => 0,
    });
    const { picks } = selectMoments([scored(dull)], action, 30);
    expect(picks).toHaveLength(1);
    expect(picks[0].score).toBeLessThanOrEqual(MIN_SCORE);
  });

  it('uses every picked video, with shorter clips when they outnumber the slots', () => {
    // 20 picks at 30 s: 12 slots of 2.5 s used to drop 8 of them.
    const clips = Array.from({ length: 20 }, (_, i) =>
      scored(busyClip(`c${i}`, 30, [i % 2 === 0 ? 10 : 20], 1000 + i)),
    );
    const result = selectMoments(clips, action, 30);
    expect(new Set(result.picks.map(p => p.uri)).size).toBe(20);
    expect(result.clipSec).toBeCloseTo(1.5);
    expect(result.picks.map(p => p.uri)).toEqual(clips.map(c => c.signals.uri));
  });

  it('shortens the edit instead of repeating when footage runs out', () => {
    const s = busyClip('short', 12, [3, 9]);
    const result = selectMoments([scored(s)], action, 60);
    expect(result.picks.length).toBeLessThan(slotsFor(60, action));
    expect(result.targetSec).toBe(result.picks.length * result.clipSec);
    expect(new Set(result.picks.map(p => p.startSec)).size).toBe(
      result.picks.length,
    );
  });

  it('orders the edit by filming time, then in-point', () => {
    const late = busyClip('late', 40, [5, 25], 2000);
    const early = busyClip('early', 40, [5, 25], 1000);
    const { picks } = selectMoments([scored(late), scored(early)], action, 15);
    const uris = picks.map(p => p.uri);
    expect(uris.indexOf('early')).toBeLessThan(uris.indexOf('late'));
    const earlyStarts = picks
      .filter(p => p.uri === 'early')
      .map(p => p.startSec);
    expect(earlyStarts).toEqual([...earlyStarts].sort((a, b) => a - b));
  });

  it('skips clips shorter than 2 s and says why', () => {
    const tiny = makeSignals({ uri: 'tiny', durationSec: 1.5 });
    const ok = busyClip('ok', 30, [10]);
    const result = selectMoments([scored(tiny), scored(ok)], action, 15);
    expect(result.skipped).toEqual([{ uri: 'tiny', reason: 'too_short' }]);
    expect(result.picks.every(p => p.uri === 'ok')).toBe(true);
  });

  it('carries reasons and face count onto picks', () => {
    const s = makeSignals({
      durationSec: 20,
      faceCount: t => (t >= 8 && t <= 11 ? 2 : 0),
      faceArea: t => (t >= 8 && t <= 11 ? 0.3 : 0),
      smile: t => (t >= 8 && t <= 11 ? 0.9 : -1),
      blur: t => 400 + (t % 3) * 50,
    });
    const people = PRESETS.people;
    const { picks } = selectMoments(
      [{ signals: s, windows: scoreClip(s, people) }],
      people,
      3,
    );
    expect(picks[0].faceCount).toBe(2);
    expect(picks[0].reasons).toContain('smiles');
  });
});

describe('avoidCut', () => {
  const w = { startSec: 10, endSec: 13, sceneCuts: [11.5] };

  it('keeps the shot after the cut when the peak is after it', () => {
    expect(avoidCut(w, 12, 60)).toEqual({
      startSec: 11.5,
      endSec: 14.5,
      shifted: true,
    });
  });

  it('keeps the shot before the cut when the peak is before it', () => {
    expect(avoidCut(w, 10.5, 60)).toEqual({
      startSec: 8.5,
      endSec: 11.5,
      shifted: true,
    });
  });

  it('ignores cuts within 0.5 s of the window edge', () => {
    const edge = { startSec: 10, endSec: 13, sceneCuts: [10.3, 12.8] };
    expect(avoidCut(edge, 11, 60).shifted).toBe(false);
  });

  it('stays inside the source', () => {
    const nearEnd = { startSec: 57, endSec: 60, sceneCuts: [58.5] };
    const r = avoidCut(nearEnd, 59, 60);
    expect(r.endSec).toBeLessThanOrEqual(60);
    expect(r.startSec).toBeGreaterThanOrEqual(58.5);
  });
});

describe('peakTime', () => {
  it('ignores flat audio and uses the motion burst', () => {
    const s = makeSignals({
      durationSec: 40,
      motion: t => (t >= 20 && t <= 22 ? 0.7 : 0.02),
      peak: () => 0.3, // steady background noise
    });
    expect(peakTime(s, 19, 22)).toBe(20);
  });

  it('uses an audio peak that stands out', () => {
    const s = makeSignals({
      durationSec: 40,
      motion: t => (t === 20 ? 0.7 : 0.02),
      peak: t => (t === 21.5 ? 0.9 : 0.2),
    });
    expect(peakTime(s, 19, 22)).toBe(21.5);
  });

  it('falls back to the middle when nothing stands out', () => {
    expect(peakTime(makeSignals({ durationSec: 40 }), 10, 13)).toBe(11.5);
  });
});

import { makeTrack } from '../__fixtures__/tracks';
import { chooseBeatCount, PEAK_POSITION, placeOnBeats } from '../beats';
import type { Pick } from '../../types/engine';

const pick = (over: Partial<Pick> = {}): Pick => ({
  uri: 'u',
  clipIndex: 0,
  startSec: 10,
  endSec: 13,
  peakSec: 11,
  score: 0.8,
  reasons: [],
  faceCount: 0,
  createdAtMs: 0,
  sourceDurationSec: 60,
  shiftedToCut: false,
  ...over,
});

describe('chooseBeatCount', () => {
  const beats = makeTrack(120).beats; // 0.5 s per beat

  it('picks the beat count closest to the target length', () => {
    expect(chooseBeatCount(beats, 0, 2.5, 60)).toBe(4); // even 2.0 s wins over odd 2.5 s
    expect(chooseBeatCount(beats, 0, 4, 60)).toBe(8);
  });

  it('prefers even counts on a near tie', () => {
    // 3 beats = 1.5 s is exact, but 4 beats = 2.0 s is close and even.
    expect(chooseBeatCount(beats, 0, 1.6, 60) % 2).toBe(0);
  });

  it('never makes a clip longer than its source video', () => {
    expect(chooseBeatCount(beats, 0, 4, 2.1)).toBe(4); // 2.0 s fits, 4.0 doesn't
  });
});

describe('placeOnBeats', () => {
  const track = makeTrack(120, 120);
  const picks = Array.from({ length: 12 }, (_, i) =>
    pick({ clipIndex: i, uri: `c${i}`, peakSec: 20 }),
  );

  it('cuts exactly on beats and ends on a downbeat', () => {
    const plan = placeOnBeats(picks, track, 2.5, 30);
    const beatSet = new Set(track.beats.map(b => b.toFixed(3)));
    for (const c of plan.clips) {
      expect(beatSet.has(c.editStartSec.toFixed(3))).toBe(true);
    }
    const downbeats = new Set(track.downbeats.map(b => b.toFixed(3)));
    expect(downbeats.has(plan.durationSec.toFixed(3))).toBe(true);
  });

  it('never overlaps two clips of one video', () => {
    // Peaks 2.5 s apart in one video, and one near its end.
    const near = [8, 10.5, 13, 58.5, 59.5].map((peakSec, i) =>
      pick({
        peakSec,
        startSec: peakSec - 1,
        endSec: peakSec + 2,
        clipIndex: i,
      }),
    );
    const plan = placeOnBeats(near, track, 2.5, 15);
    const spans = [...plan.clips].sort((a, b) => a.inSec - b.inSec);
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i].inSec).toBeGreaterThanOrEqual(spans[i - 1].outSec - 1e-9);
    }
    expect(spans[spans.length - 1].outSec).toBeLessThanOrEqual(60 + 1e-9);
  });

  it('lands near the requested length', () => {
    const plan = placeOnBeats(picks, track, 2.5, 30);
    expect(Math.abs(plan.durationSec - 30)).toBeLessThanOrEqual(2); // one bar
  });

  it('puts each peak ~35 % into its clip', () => {
    const plan = placeOnBeats([pick({ peakSec: 20 })], track, 2.5, 2);
    const c = plan.clips[0];
    const length = c.outSec - c.inSec;
    expect(c.inSec).toBeCloseTo(20 - PEAK_POSITION * length);
  });

  it('keeps clips inside their source video', () => {
    const plan = placeOnBeats(
      [
        pick({ peakSec: 0.2, sourceDurationSec: 10 }),
        pick({ peakSec: 9.9, sourceDurationSec: 10 }),
      ],
      track,
      2.5,
      4,
    );
    for (const c of plan.clips) {
      expect(c.inSec).toBeGreaterThanOrEqual(0);
      expect(c.outSec).toBeLessThanOrEqual(10 + 1e-9);
    }
  });

  it('places clips back to back with no gaps', () => {
    const plan = placeOnBeats(picks, track, 2.5, 30);
    for (let i = 1; i < plan.clips.length; i++) {
      const prev = plan.clips[i - 1];
      expect(plan.clips[i].editStartSec).toBeCloseTo(
        prev.editStartSec + (prev.outSec - prev.inSec),
      );
    }
  });

  it('starts the music on its first downbeat', () => {
    const offset = makeTrack(100, 120, 0.37);
    expect(placeOnBeats(picks, offset, 2.5, 15).musicStartSec).toBeCloseTo(
      0.37,
    );
  });

  it('handles no picks', () => {
    expect(placeOnBeats([], track, 2.5, 30)).toEqual({
      clips: [],
      musicStartSec: 0,
      durationSec: 0,
    });
  });
});

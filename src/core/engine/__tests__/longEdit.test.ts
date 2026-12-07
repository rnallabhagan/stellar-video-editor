import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { splitClip } from '../clipTools';
import { editLengthSec, trimClip } from '../edit';
import {
  DEFAULT_PAUSE_OPTIONS,
  FREE_GRID,
  JUMP_ZOOM_CROP,
  buildLongTimeline,
  findPauses,
  removePauses,
  snapsToBeat,
  toDb,
  trimToPlayhead,
} from '../longEdit';

/** 0.1 s audio windows: speech (−20 dB) except where [quiet] says. */
function talking(durationSec: number, quiet: (t: number) => boolean) {
  const s = makeSignals({ durationSec });
  const audioTimes: number[] = [];
  for (let i = 0; i * 0.1 < durationSec - 1e-9; i++) {
    audioTimes.push(Math.round(i * 100) / 1000);
  }
  return {
    ...s,
    audioTimes,
    rms: audioTimes.map(t => (quiet(t) ? 0.002 : 0.1)),
    peak: audioTimes.map(() => 0.3),
  };
}

describe('buildLongTimeline', () => {
  it('keeps every clip whole, in order, with music off and free cuts', () => {
    const a = makeSignals({ uri: 'a', durationSec: 600 });
    const b = makeSignals({ uri: 'b', durationSec: 42.35 });
    const { timeline, durationSec } = buildLongTimeline([a, b], makeTrack());
    expect(timeline.mode).toBe('long');
    expect(snapsToBeat(timeline)).toBe(false);
    expect(timeline.music.off).toBe(true);
    expect(timeline.clips.map(c => c.uri)).toEqual(['a', 'b']);
    expect(timeline.clips[0]).toMatchObject({ inSec: 0, outSec: 600 });
    expect(timeline.clips[1].outSec).toBeCloseTo(42.3, 3);
    expect(durationSec).toBeCloseTo(642.3, 3);
    expect(timeline.aspect).toBe('16:9');
  });

  it('shows photos for five seconds', () => {
    const p = makeSignals({
      uri: 'file:///x/photos/photo-ab.mp4',
      durationSec: 10,
    });
    const { timeline } = buildLongTimeline([p], makeTrack());
    expect(timeline.clips[0].outSec).toBe(5);
    expect(timeline.clips[0].kind).toBe('photo');
  });
});

describe('snapsToBeat', () => {
  it('defaults to on (the reel)', () => {
    expect(snapsToBeat({})).toBe(true);
    expect(snapsToBeat({ snapToBeat: false })).toBe(false);
  });
});

describe('findPauses', () => {
  it('finds long quiet stretches, padded next to speech', () => {
    const s = talking(10, t => t >= 3 && t < 4.5);
    expect(findPauses(s, 0, 10)).toEqual([{ inSec: 3.2, outSec: 4.3 }]);
  });

  it('ignores short pauses and cuts edge pauses to the edge', () => {
    const s = talking(10, t => t < 1 || (t >= 5 && t < 5.3));
    const p = findPauses(s, 0, 10);
    expect(p).toHaveLength(1);
    expect(p[0].inSec).toBe(0);
    expect(p[0].outSec).toBeCloseTo(0.8, 6);
  });

  it('follows the threshold', () => {
    const s = talking(10, t => t >= 3 && t < 5);
    // −54 dB "quiet" is louder than a −60 dB threshold: no pause.
    expect(
      findPauses(s, 0, 10, { ...DEFAULT_PAUSE_OPTIONS, thresholdDb: -60 }),
    ).toEqual([]);
  });

  it('stays inside the clip range and needs sound', () => {
    const s = talking(10, t => t >= 3 && t < 6);
    expect(findPauses(s, 4, 8)).toEqual([{ inSec: 4, outSec: 5.8 }]);
    expect(findPauses({ ...s, hasAudio: false }, 0, 10)).toEqual([]);
  });

  it('converts RMS to dBFS', () => {
    expect(toDb(1)).toBe(0);
    expect(toDb(0.1)).toBeCloseTo(-20, 6);
    expect(toDb(0)).toBe(-120);
  });
});

describe('removePauses', () => {
  const s = talking(20, t => (t >= 4 && t < 6) || (t >= 12 && t < 13));
  const clips = buildLongTimeline([{ ...s, uri: 'a' }], makeTrack()).timeline
    .clips;
  const signals = [{ ...s, uri: 'a' }];

  it('splits the clip around each pause and reports what it took out', () => {
    const r = removePauses(clips, signals);
    expect(r.cuts).toBe(2);
    expect(r.clips.map(c => [c.inSec, c.outSec])).toEqual([
      [0, 4.2],
      [5.8, 12.2],
      [12.8, 20],
    ]);
    expect(r.clips.map(c => c.id)).toEqual(['0-0', '0-0-p1', '0-0-p2']);
    expect(r.removedSec).toBeCloseTo(2.2, 3);
    expect(editLengthSec(r.clips)).toBeCloseTo(17.8, 3);
  });

  it('pushes in on every other piece with jump zoom', () => {
    const r = removePauses(clips, signals, DEFAULT_PAUSE_OPTIONS, true);
    expect(r.clips.map(c => c.crop)).toEqual([
      undefined,
      JUMP_ZOOM_CROP,
      undefined,
    ]);
  });

  it('keeps the transition on the last piece only', () => {
    const withT = [
      { ...clips[0], transitionOut: { type: 'dip' as const, beats: 1 } },
    ];
    const r = removePauses(withT, signals);
    expect(r.clips.map(c => !!c.transitionOut)).toEqual([false, false, true]);
  });

  it('leaves photos, silent clips and clips without pauses alone', () => {
    const quietAll = talking(10, () => true);
    const r = removePauses(
      [{ ...clips[0], uri: 'q', outSec: 10, sourceDurationSec: 10 }],
      [{ ...quietAll, uri: 'q' }],
    );
    expect(r.cuts).toBe(0);
    expect(r.clips).toHaveLength(1);
  });
});

describe('free cuts on FREE_GRID', () => {
  const s = makeSignals({ uri: 'a', durationSec: 30 });
  const { clips } = buildLongTimeline([s], makeTrack()).timeline;

  it('splits exactly at the playhead (0.1 s)', () => {
    const r = splitClip(clips, FREE_GRID, 0, 12.34, 'n');
    expect(r?.map(c => [c.inSec, c.outSec])).toEqual([
      [0, 12.3],
      [12.3, 30],
    ]);
  });

  it('trims in 0.1 s steps', () => {
    const r = trimClip(clips, FREE_GRID, 0, 'end', -5);
    expect(r?.[0].outSec).toBeCloseTo(29.5, 6);
  });

  it('ripple trims to the playhead', () => {
    const start = trimToPlayhead(clips, FREE_GRID, 0, 10, 'start');
    expect(start?.[0]).toMatchObject({ inSec: 10, outSec: 30 });
    const end = trimToPlayhead(clips, FREE_GRID, 0, 10, 'end');
    expect(end?.[0]).toMatchObject({ inSec: 0, outSec: 10 });
    expect(trimToPlayhead(clips, FREE_GRID, 0, 0.1, 'start')).toBeNull();
  });
});

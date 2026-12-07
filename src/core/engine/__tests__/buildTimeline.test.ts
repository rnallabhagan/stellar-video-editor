import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { buildTimeline } from '../buildTimeline';

/** 20 one-minute clips with a few lively moments each. */
const twentyClips = Array.from({ length: 20 }, (_, i) =>
  makeSignals({
    uri: `content://clip/${i}`,
    durationSec: 60,
    createdAtMs: 1_000 * i,
    motion: t => ((t + i * 7) % 17 < 2 ? 0.5 : 0.04),
    peak: t => ((t + i * 5) % 23 < 1 ? 0.9 : 0.2),
    blur: t => 300 + ((t * 13 + i) % 7) * 40,
  }),
);
const track = makeTrack(118, 180);

describe('buildTimeline', () => {
  it.each([
    [118, 30],
    [140, 30],
    [140, 15],
  ])('uses all 20 picked clips (%i BPM, %i s), in date order', (bpm, sec) => {
    for (const snapToBeat of [true, false]) {
      const { timeline } = buildTimeline({
        clips: twentyClips,
        preset: 'action',
        targetDurationSec: sec as 15 | 30,
        track: makeTrack(bpm, 180),
        snapToBeat,
      });
      const uris = timeline.clips.map(c => c.uri);
      expect(new Set(uris).size).toBe(20);
      expect([...new Set(uris)]).toEqual(twentyClips.map(c => c.uri));
    }
  });

  it('builds a valid render contract', () => {
    const { timeline, durationSec } = buildTimeline({
      clips: twentyClips,
      preset: 'action',
      targetDurationSec: 30,
      track,
    });
    expect(timeline.version).toBe(2);
    // v2 defaults = how v1 rendered.
    expect(timeline.music.gainDb).toBe(0);
    expect(timeline.originalGainDb).toBe(-14);
    expect(timeline.aspect).toBe('16:9');
    expect(timeline.themeId).toBeNull();
    expect(timeline.overlays).toEqual([]);
    expect(timeline.clips.length).toBeGreaterThan(5);
    expect(timeline.music.trackId).toBe(track.id);
    expect(Math.abs(durationSec - 30)).toBeLessThanOrEqual((60 / 118) * 4); // ≤ 1 bar
    const total = timeline.clips.reduce((s, c) => s + (c.outSec - c.inSec), 0);
    expect(total).toBeCloseTo(durationSec, 2);
    for (const c of timeline.clips) {
      expect(c.outSec).toBeGreaterThan(c.inSec);
      expect(c.inSec).toBeGreaterThanOrEqual(0);
      expect(c.outSec).toBeLessThanOrEqual(60);
    }
    expect(new Set(timeline.clips.map(c => c.id)).size).toBe(
      timeline.clips.length,
    );
  });

  it('is deterministic', () => {
    const input = {
      clips: twentyClips,
      preset: 'people' as const,
      targetDurationSec: 15 as const,
      track,
    };
    expect(buildTimeline(input)).toEqual(buildTimeline(input));
  });

  it('scores 20 clips in under 300 ms (§9.7)', () => {
    const started = Date.now();
    for (const preset of ['action', 'people', 'scenic'] as const) {
      buildTimeline({
        clips: twentyClips,
        preset,
        targetDurationSec: 60,
        track,
      });
    }
    const perRun = (Date.now() - started) / 3;
    expect(perRun).toBeLessThan(300);
  });

  it('gives a shorter edit when there is too little footage', () => {
    const short = [
      makeSignals({ durationSec: 8, motion: t => (t === 4 ? 0.5 : 0.02) }),
    ];
    const { durationSec } = buildTimeline({
      clips: short,
      preset: 'action',
      targetDurationSec: 60,
      track,
    });
    expect(durationSec).toBeGreaterThan(0);
    expect(durationSec).toBeLessThan(15);
  });

  it('reports skipped clips', () => {
    const { skipped } = buildTimeline({
      clips: [
        makeSignals({ uri: 'tiny', durationSec: 1 }),
        ...twentyClips.slice(0, 2),
      ],
      preset: 'scenic',
      targetDurationSec: 15,
      track,
    });
    expect(skipped).toEqual([{ uri: 'tiny', reason: 'too_short' }]);
  });
});

describe('photos (Phase 13)', () => {
  const still = (i: number): ReturnType<typeof makeSignals> =>
    makeSignals({
      uri: `file:///data/files/photos/photo-${i}a2b.mp4`,
      durationSec: 10,
      createdAtMs: 500 + i,
      motion: () => 0,
      hasAudio: false,
    });

  it('puts every picked photo in once, as a photo clip, videos filling the rest', () => {
    const { timeline } = buildTimeline({
      clips: [still(1), ...twentyClips.slice(0, 3), still(2)],
      preset: 'action',
      targetDurationSec: 30,
      track,
    });
    const photos = timeline.clips.filter(c => c.kind === 'photo');
    expect(photos.map(c => c.uri).sort()).toEqual(
      [still(1).uri, still(2).uri].sort(),
    );
    expect(photos.every(c => c.inSec < 1)).toBe(true);
    expect(timeline.clips.length).toBeGreaterThan(2);
    expect(timeline.clips.filter(c => c.kind !== 'photo').length).toBe(
      timeline.clips.length - 2,
    );
  });

  it('makes an edit from photos alone', () => {
    const { timeline } = buildTimeline({
      clips: [still(1), still(2), still(3)],
      preset: 'scenic',
      targetDurationSec: 15,
      track,
    });
    expect(timeline.clips).toHaveLength(3);
    expect(timeline.clips.every(c => c.kind === 'photo')).toBe(true);
  });
});

describe('buildTimeline without beat snapping (Standard mode)', () => {
  const free = buildTimeline({
    clips: twentyClips,
    preset: 'action',
    targetDurationSec: 30,
    track,
    snapToBeat: false,
  });

  it('marks the edit as not cut on the beat', () => {
    expect(free.timeline.snapToBeat).toBe(false);
    expect(
      buildTimeline({
        clips: twentyClips,
        preset: 'action',
        targetDurationSec: 30,
        track,
      }).timeline.snapToBeat,
    ).toBeUndefined();
  });

  it('cuts in 0.1 s steps to the target length', () => {
    expect(free.durationSec).toBeCloseTo(30, 1);
    for (const c of free.timeline.clips) {
      const len = (c.outSec - c.inSec) * 10;
      expect(Math.abs(len - Math.round(len))).toBeLessThan(1e-6);
    }
  });
});

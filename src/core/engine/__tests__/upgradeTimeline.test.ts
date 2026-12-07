import type { Timeline } from '../../types/timeline';
import { upgradeTimeline } from '../upgradeTimeline';

/** A timeline exactly as v1 of the app saved it to SQLite. */
const savedV1 = {
  version: 1,
  clips: [
    {
      id: 'c1',
      uri: 'content://media/1',
      inSec: 2,
      outSec: 4.5,
      reasons: ['loud'],
      score: 0.8,
      beatCount: 5,
      origin: 'user',
    },
  ],
  music: {
    trackId: 'test-120',
    uri: 'asset:///music/test-120.m4a',
    startSec: 0,
  },
  targetDurationSec: 30,
  keepOriginalAudio: false,
  fadeOutSec: 1,
};

describe('upgradeTimeline', () => {
  it('upgrades v1 with defaults that render like v1', () => {
    const t = upgradeTimeline(JSON.parse(JSON.stringify(savedV1)));
    expect(t.version).toBe(2);
    expect(t.music).toEqual({ ...savedV1.music, gainDb: 0 });
    expect(t.originalGainDb).toBe(-14);
    expect(t.aspect).toBe('16:9');
    expect(t.themeId).toBeNull();
    expect(t.overlays).toEqual([]);
  });

  it('keeps everything v1 had, including user edits', () => {
    const t = upgradeTimeline(JSON.parse(JSON.stringify(savedV1)));
    expect(t.clips).toEqual(savedV1.clips);
    expect(t.keepOriginalAudio).toBe(false);
    expect(t.targetDurationSec).toBe(30);
    expect(t.fadeOutSec).toBe(1);
  });

  it('passes v2 through untouched', () => {
    const v2 = upgradeTimeline(savedV1);
    expect(upgradeTimeline(v2)).toBe(v2);
  });

  it('survives a save → load round trip', () => {
    const once = upgradeTimeline(savedV1);
    const reloaded: Timeline = upgradeTimeline(
      JSON.parse(JSON.stringify(once)),
    );
    expect(reloaded).toEqual(once);
  });

  it('rejects unknown versions and junk', () => {
    expect(() => upgradeTimeline({ ...savedV1, version: 99 })).toThrow(
      'Unknown timeline version 99',
    );
    expect(() => upgradeTimeline(null)).toThrow();
    expect(() => upgradeTimeline('{}')).toThrow();
  });

  it('moves effects saved by the inline Effects panel onto beats', () => {
    const v2 = upgradeTimeline(savedV1);
    const old = {
      ...v2,
      clips: [
        {
          ...v2.clips[0],
          // 2.5 s over 5 beats: 0.5 s a beat.
          effects: [
            {
              type: 'zoom',
              startSec: 1,
              beats: 2,
              durationSec: 1,
              strength: 0.4,
            },
            { type: 'leak', startSec: 0.5, durationSec: 0.5, strength: 0.6 },
            { type: 'grain', startSec: 2.4, durationSec: 2, strength: 0.3 },
          ],
        },
      ],
    };
    const [clip] = upgradeTimeline(JSON.parse(JSON.stringify(old))).clips;
    expect(clip.effects?.map(e => [e.type, e.startBeat, e.beats])).toEqual([
      ['zoomPunch', 2, 2],
      ['lightLeak', 1, 1],
      ['grain', 4, 1],
    ]);
    expect(clip.effects?.[1].strength).toBe(0.6);
  });

  it('leaves current effects alone', () => {
    const v2 = upgradeTimeline(savedV1);
    const now = {
      ...v2,
      clips: [
        {
          ...v2.clips[0],
          effects: [{ type: 'glow', startBeat: 1, beats: 2, strength: 0.3 }],
        },
      ],
    } as Timeline;
    expect(upgradeTimeline(now)).toBe(now);
  });
});

describe('seconds lengths with Cut on the beat off (mobile R1)', () => {
  const free = (snapToBeat: boolean | undefined, mode?: 'long') =>
    ({
      version: 2,
      ...(snapToBeat === undefined ? {} : { snapToBeat }),
      ...(mode ? { mode } : {}),
      clips: [
        {
          id: 'a',
          uri: 'u',
          inSec: 0,
          outSec: 3,
          reasons: [],
          score: 0.5,
          beatCount: 30,
          sourceDurationSec: 20,
          effects: [
            { type: 'zoomPunch', startBeat: 0, beats: 1, strength: 0.6 },
            { type: 'freeze', startBeat: 5, beats: 1, strength: 1 },
            { type: 'glow', startBeat: 20, beats: 7, strength: 0.4 },
          ],
          transitionOut: { type: 'crossfade', beats: 1 },
        },
        {
          id: 'b',
          uri: 'u',
          inSec: 5,
          outSec: 8,
          reasons: [],
          score: 0.5,
          beatCount: 30,
          sourceDurationSec: 20,
          transitionOut: { type: 'dip', beats: 12 },
        },
      ],
      music: { trackId: 'x', uri: 'y', startSec: 0, gainDb: 0 },
      targetDurationSec: 30,
      keepOriginalAudio: true,
      fadeOutSec: 1,
      originalGainDb: -14,
      aspect: '9:16',
      themeId: null,
      overlays: [],
    } as unknown as Timeline);

  it('0.1 s effects and ½–4 step transitions become seconds; user lengths stay', () => {
    const t = upgradeTimeline(free(false));
    const [a, b] = t.clips;
    const fx = Object.fromEntries((a.effects ?? []).map(e => [e.type, e]));
    expect(fx.zoomPunch.beats).toBe(10);
    expect(fx.zoomPunch.durationSec).toBeCloseTo(1);
    expect(fx.freeze.beats).toBe(15);
    expect(fx.freeze.durationSec).toBeCloseTo(1.5);
    expect(fx.glow.beats).toBe(7);
    expect(a.transitionOut).toMatchObject({ beats: 5 });
    expect(a.transitionOut?.durationSec).toBeCloseTo(0.5);
    expect(b.transitionOut?.beats).toBe(12);
  });

  it('leaves beat-snapped edits and long videos alone', () => {
    for (const saved of [free(undefined), free(true), free(false, 'long')]) {
      const t = upgradeTimeline(saved);
      expect(t.clips[0].effects?.[0].beats).toBe(1);
      expect(t.clips[0].transitionOut?.beats).toBe(1);
    }
  });
});

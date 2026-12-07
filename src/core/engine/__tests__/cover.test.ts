import { COVER_SEC, coverChangesVideo, frameAt, withCover } from '../cover';
import type { Timeline, TimelineClip } from '../../types/timeline';

const clip = (
  id: string,
  inSec: number,
  outSec: number,
  extra: Partial<TimelineClip> = {},
): TimelineClip => ({
  id,
  uri: `content://v/${id}`,
  inSec,
  outSec,
  reasons: [],
  score: 0.5,
  ...extra,
});

const timeline = (
  clips: TimelineClip[],
  cover?: Timeline['cover'],
): Timeline => ({
  version: 2,
  clips,
  music: { trackId: 't', uri: 'asset:///t', startSec: 2, gainDb: 0 },
  targetDurationSec: 15,
  keepOriginalAudio: true,
  originalGainDb: -14,
  fadeOutSec: 1,
  aspect: '9:16',
  themeId: null,
  overlays: [
    {
      id: 'x',
      kind: 'text',
      text: 'Hi',
      startSec: 1,
      endSec: 3,
      x: 0.5,
      y: 0.5,
      styleId: 'marquee',
    },
  ],
  cover,
});

describe('frameAt', () => {
  const clips = [clip('a', 10, 12), clip('b', 4, 8, { speed: 2 })];
  it('finds the clip and its source second, sped clips included', () => {
    expect(frameAt(clips, 0.5)).toEqual({ index: 0, sourceSec: 10.5 });
    // 2 s into the edit = clip b's start; 3 s = 1 s in at 2× = source 6.
    expect(frameAt(clips, 3)).toEqual({ index: 1, sourceSec: 6 });
    // Past the end: the last frame of the last clip.
    expect(frameAt(clips, 99)?.index).toBe(1);
    expect(frameAt([], 1)).toBeNull();
  });

  it('a held freeze shows its first frame', () => {
    const frozen = clip('f', 0, 2, {
      effects: [
        {
          type: 'freeze',
          startBeat: 1,
          beats: 2,
          strength: 1,
          startSec: 0.5,
          durationSec: 1,
        },
      ],
    });
    expect(frameAt([frozen], 1)?.sourceSec).toBe(0.5); // held
    expect(frameAt([frozen], 2)?.sourceSec).toBe(1); // 1 s of footage played
  });
});

describe('withCover', () => {
  const clips = [
    clip('a', 10, 12, {
      filterId: 'ember',
      transitionOut: { type: 'dip', beats: 1 },
    }),
    clip('b', 4, 8),
  ];

  it('leaves the video alone when the cover is the first frame or off', () => {
    const first = timeline(clips, { sec: 0, atStart: true });
    expect(coverChangesVideo(first)).toBe(false);
    expect(withCover(first)).toBe(first);
    const off = timeline(clips, { sec: 3, atStart: false });
    expect(withCover(off)).toBe(off);
  });

  it('puts the cover frame first for 0.1 s and moves everything else along', () => {
    const tl = timeline(clips, { sec: 3, atStart: true });
    const out = withCover(tl);
    expect(out.clips).toHaveLength(3);
    expect(out.clips[0]).toMatchObject({
      uri: 'content://v/b',
      inSec: 5,
      outSec: 5 + COVER_SEC,
      volume: 0,
    });
    expect(out.clips[0].transitionOut).toBeUndefined();
    // Text and music keep their place against the clips.
    expect(out.overlays[0]).toMatchObject({ startSec: 1.1, endSec: 3.1 });
    expect(out.music.startSec).toBeCloseTo(1.9);
    // Its look comes along (cover a: same filter).
    const onA = withCover(timeline(clips, { sec: 1, atStart: true }));
    expect(onA.clips[0]).toMatchObject({ filterId: 'ember', inSec: 11 });
    expect(onA.clips[0].transitionOut).toBeUndefined();
  });
});

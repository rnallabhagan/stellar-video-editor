import { stillTimeline } from '../thumbnail';
import type { Timeline } from '../../types/timeline';

const timeline = {
  version: 2,
  clips: [
    {
      id: 'a',
      uri: 'a',
      inSec: 10,
      outSec: 30,
      reasons: [],
      score: 0,
      sourceDurationSec: 40,
      transitionOut: { type: 'dip', beats: 1, durationSec: 0.5 },
    },
  ],
  music: { trackId: 't', uri: 'm', startSec: 0, gainDb: 0 },
  aspect: '9:16',
  overlays: [{ id: 'x' }],
  fadeOutSec: 1,
} as unknown as Timeline;

describe('stillTimeline', () => {
  it('cuts a short 16:9 piece around the moment, with the title', () => {
    const plan = stillTimeline(timeline, 0, 5, 'My shelf', 'marquee');
    expect(plan?.timeline.clips[0]).toMatchObject({
      inSec: 13.5,
      outSec: 15.5,
      id: 'still',
    });
    expect(plan?.timeline.clips[0].transitionOut).toBeUndefined();
    expect(plan?.atSec).toBeCloseTo(1.5, 6);
    expect(plan?.timeline.aspect).toBe('16:9');
    expect(plan?.timeline.music.off).toBe(true);
    expect(plan?.timeline.fadeOutSec).toBe(0);
    expect(plan?.timeline.overlays).toHaveLength(1);
    expect(plan?.timeline.overlays[0]).toMatchObject({
      text: 'My shelf',
      styleId: 'marquee',
      endSec: 2,
    });
  });

  it('starts at the source start and has no text without a title', () => {
    const at0 = { ...timeline, clips: [{ ...timeline.clips[0], inSec: 0 }] };
    const plan = stillTimeline(at0, 0, 0.5, '  ', 'marquee');
    expect(plan?.timeline.clips[0].inSec).toBe(0);
    expect(plan?.atSec).toBeCloseTo(0.5, 6);
    expect(plan?.timeline.overlays).toEqual([]);
  });

  it('needs a clip', () => {
    expect(stillTimeline(timeline, 3, 0, '', 'marquee')).toBeNull();
  });
});

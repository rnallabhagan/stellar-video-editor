import type { Timeline, TimelineClip } from 'stellar-core/types/timeline';
import { audioPlan, envelopeAt, gainAt } from '../audioPlan';
import { dbToLinear, editPlan } from '../plan';

const clip = (
  id: string,
  inSec: number,
  len: number,
  extra: Partial<TimelineClip> = {},
): TimelineClip => ({
  id,
  uri: `u/${id}`,
  inSec,
  outSec: inSec + len,
  reasons: [],
  score: 0,
  ...extra,
});

function edit(clips: TimelineClip[], extra: Partial<Timeline> = {}): Timeline {
  return {
    version: 2,
    clips,
    music: {
      trackId: 't',
      uri: 'asset:///music/t.m4a',
      startSec: 2.5,
      gainDb: 0,
    },
    targetDurationSec: 15,
    keepOriginalAudio: true,
    originalGainDb: -14,
    fadeOutSec: 0,
    aspect: '16:9',
    themeId: null,
    overlays: [],
    ...extra,
  } as Timeline;
}

const plan = (t: Timeline) => audioPlan(t, editPlan(t));
const near = (a: number, b: number, eps = 1e-9): void =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(eps);

describe('audio plan (↔ the phone’s audio mix)', () => {
  it('music from its start point for the edit’s length; clips at −14 dB under it', () => {
    const p = plan(edit([clip('a', 1, 2), clip('b', 5, 3, { volume: 0.5 })]));
    const [music, a, b] = p.pieces;
    expect(music).toMatchObject({
      kind: 'music',
      fromSec: 2.5,
      toSec: 7.5,
      atSec: 0,
    });
    near(gainAt(music.curve, 4), 1);
    expect(a).toMatchObject({
      kind: 'clip',
      uri: 'u/a',
      fromSec: 1,
      toSec: 3,
      atSec: 0,
    });
    near(gainAt(a.curve, 1), dbToLinear(-14));
    expect(b).toMatchObject({ fromSec: 5, toSec: 8, atSec: 2 });
    near(gainAt(b.curve, 3), dbToLinear(-14) * 0.5);
  });

  it('no music: the clips at full level (music off, or none)', () => {
    const off = plan(
      edit([clip('a', 0, 2)], {
        music: { trackId: 't', uri: 'm', startSec: 0, gainDb: 0, off: true },
      }),
    );
    expect(off.pieces.map(p => p.kind)).toEqual(['clip']);
    near(gainAt(off.pieces[0].curve, 1), 1);
  });

  it('clips’ own sound left out: the music only', () => {
    const p = plan(edit([clip('a', 0, 2)], { keepOriginalAudio: false }));
    expect(p.pieces.map(p => p.kind)).toEqual(['music']);
  });

  it('everything ramps to silence over the end fade', () => {
    const p = plan(edit([clip('a', 0, 4), clip('b', 0, 6)], { fadeOutSec: 1 }));
    const [music, , b] = p.pieces;
    near(gainAt(music.curve, 8.9), 1);
    near(gainAt(music.curve, 9.5), 0.5);
    near(gainAt(music.curve, 10), 0);
    near(gainAt(b.curve, 9.5), dbToLinear(-14) * 0.5);
  });

  it('a clip starting inside the fade continues the level the fade began with (Swift gainParams)', () => {
    // 2 s fade over a cut at 3 s; b is muted but fades from a's level.
    const p = plan(
      edit([clip('a', 0, 3), clip('b', 0, 1, { volume: 0 })], {
        fadeOutSec: 2,
        music: undefined,
      }),
    );
    const b = p.pieces.find(x => x.uri === 'u/b');
    expect(b).toBeDefined();
    near(gainAt(b?.curve ?? [], 3), 0.5); // 1 s into a 2 s fade from full
    near(gainAt(b?.curve ?? [], 4), 0);
  });

  it('a muted clip before the fade is left out', () => {
    const p = plan(edit([clip('a', 0, 2, { volume: 0 }), clip('b', 0, 2)]));
    expect(p.pieces.map(x => x.uri)).toEqual(['asset:///music/t.m4a', 'u/b']);
  });

  it('ducking: the music follows its envelope, then fades from where it was', () => {
    const envelope = [
      { sec: 1, gain: 1 },
      { sec: 2, gain: 0.25 },
      { sec: 3, gain: 0.25 },
      { sec: 4, gain: 1 },
    ];
    near(envelopeAt(envelope, 0), 1);
    near(envelopeAt(envelope, 1.5), 0.625);
    near(envelopeAt(envelope, 9), 1);
    near(envelopeAt([], 3), 1);
    const p = plan(
      edit([clip('a', 0, 5)], {
        fadeOutSec: 2,
        music: { trackId: 't', uri: 'm', startSec: 0, gainDb: -6, envelope },
      }),
    );
    const g = dbToLinear(-6);
    const { curve } = p.pieces[0];
    near(gainAt(curve, 2.5), 0.25 * g);
    near(gainAt(curve, 3), 0.25 * g); // the fade begins at 3 s from the ducked level
    near(gainAt(curve, 4), 0.125 * g);
    near(gainAt(curve, 5), 0);
  });

  it('freeze holds and sped clips are silent (sped sound comes with the speed step)', () => {
    const freeze = clip('a', 1, 1, {
      effects: [
        {
          type: 'freeze',
          startBeat: 0,
          beats: 2,
          strength: 1,
          startSec: 0.5,
          durationSec: 1,
        },
      ],
    });
    const p = plan(
      edit([freeze, clip('b', 0, 2, { speed: 2 })], { music: undefined }),
    );
    expect(p.pieces.map(x => [x.fromSec, x.toSec, x.atSec])).toEqual([
      [1, 1.5, 0],
      [1.5, 2, 1.5],
    ]);
  });
});

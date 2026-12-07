import {
  applyEffectToAll,
  clipsWithEffect,
  removeEffectFromAll,
  EFFECTS,
  effectOf,
  freezeSecOf,
  layEffects,
  toggleEffect,
  updateEffect,
} from '../effects';
import type { TimelineClip } from '../../types/timeline';
import { newEffectBeats, stepsPerBeat } from '../edit';

const clip: TimelineClip = {
  id: 'a',
  uri: 'u/a',
  inSec: 0,
  outSec: 4,
  reasons: [],
  score: 0.5,
  beatCount: 8,
};
const half = (from: number, n: number): number => n * 0.5 + from * 0;

describe('effects', () => {
  it('toggles an effect on at the playhead beat and off again', () => {
    const on = toggleEffect([clip], 0, 'glow', 3.7);
    expect(effectOf(on[0], 'glow')).toEqual({
      type: 'glow',
      startBeat: 3,
      beats: 1,
      strength: EFFECTS.find(e => e.type === 'glow')?.strength,
    });
    expect(toggleEffect(on, 0, 'glow', 0)[0].effects).toBeUndefined();
  });

  it('clamps strength and keeps effects inside the clip', () => {
    const on = toggleEffect([clip], 0, 'grain', 7);
    expect(
      effectOf(updateEffect(on, 0, 'grain', { strength: 2 })[0], 'grain')
        ?.strength,
    ).toBe(1);
    const laid = layEffects(
      [{ type: 'glow', startBeat: 7, beats: 4, strength: 0.4 }],
      8,
      half,
    );
    expect(laid[0]).toMatchObject({ startBeat: 4, beats: 4, durationSec: 2 });
  });

  it('freezes only unsped clips', () => {
    const fx = [
      {
        type: 'freeze' as const,
        startBeat: 0,
        beats: 2,
        strength: 1,
        durationSec: 1,
      },
    ];
    expect(freezeSecOf({ effects: fx })).toBe(1);
    expect(freezeSecOf({ effects: fx, speed: 2 })).toBe(0);
  });
});

describe('lengths with Cut on the beat off (mobile R1)', () => {
  it('a beat of the length controls is 0.5 s on the 0.1 s grid; effects take seconds', () => {
    const free = [0, 0.1];
    const beats = [0, 0.5, 1];
    expect(stepsPerBeat(free)).toBe(5);
    expect(stepsPerBeat(beats)).toBe(1);
    expect(newEffectBeats('zoomPunch', free)).toBe(10);
    expect(newEffectBeats('freeze', free)).toBe(15);
    expect(newEffectBeats('freeze', beats)).toBe(1);
  });
});

describe('an effect on every clip', () => {
  const at = (id: string, extra: Partial<TimelineClip> = {}): TimelineClip => ({
    ...clip,
    id,
    ...extra,
  });

  it('copies the effect to every clip that lacks it, same beat, length and strength', () => {
    const clips = [at('a'), at('b'), at('c')];
    const on = updateEffect(toggleEffect(clips, 0, 'glow', 2), 0, 'glow', {
      beats: 3,
      strength: 0.8,
    });
    const all = applyEffectToAll(on, 0, 'glow');
    for (const c of all) {
      expect(effectOf(c, 'glow')).toMatchObject({
        startBeat: 2,
        beats: 3,
        strength: 0.8,
      });
    }
    expect(clipsWithEffect(all, 'glow')).toBe(3);
  });

  it('leaves clips that have it alone, skips freeze on sped clips', () => {
    const mine = toggleEffect([at('a'), at('b')], 1, 'grain', 0);
    const own = effectOf(mine[1], 'grain');
    const src = updateEffect(toggleEffect(mine, 0, 'grain', 1), 0, 'grain', {
      strength: 0.2,
    });
    expect(effectOf(applyEffectToAll(src, 0, 'grain')[1], 'grain')).toEqual(
      own,
    );
    const frozen = applyEffectToAll(
      toggleEffect([at('a'), at('b', { speed: 2 })], 0, 'freeze', 0),
      0,
      'freeze',
    );
    expect(effectOf(frozen[1], 'freeze')).toBeUndefined();
  });

  it('removes it from every clip, and changes nothing without a source', () => {
    const clips = applyEffectToAll(
      toggleEffect([at('a'), at('b')], 0, 'glow', 0),
      0,
      'glow',
    );
    const off = removeEffectFromAll(clips, 'glow');
    expect(clipsWithEffect(off, 'glow')).toBe(0);
    expect(off.every(c => c.effects === undefined)).toBe(true);
    expect(applyEffectToAll(off, 0, 'glow')).toEqual(off);
  });
});

import { makeSignals } from '../__fixtures__/signals';
import { PRESETS } from '../presets';
import { exposureOk, scoreClip, weightedSum, withoutFaces } from '../score';

const best = <T extends { score: number }>(xs: T[]): T =>
  xs.reduce((a, b) => (b.score > a.score ? b : a));

describe('presets', () => {
  it.each(Object.entries(PRESETS))('%s weights sum to 1', (_, p) => {
    const w = p.weights;
    expect(w.audio + w.motion + w.faces + w.quality).toBeCloseTo(1);
  });
});

describe('exposureOk', () => {
  it('is 0 when too dark or blown out', () => {
    expect(exposureOk(20, 0)).toBe(0);
    expect(exposureOk(240, 0)).toBe(0);
  });
  it('is 1 − clipped otherwise', () => {
    expect(exposureOk(120, 0.1)).toBeCloseTo(0.9);
  });
});

describe('weightedSum', () => {
  const w = PRESETS.action.weights;
  it('shares the audio weight out when there is no audio', () => {
    const c = { audio: null, motion: 1, faces: 1, quality: 1 };
    expect(weightedSum(c, w)).toBeCloseTo(1);
  });
  it('uses all four components when audio exists', () => {
    const c = { audio: 0, motion: 1, faces: 1, quality: 1 };
    expect(weightedSum(c, w)).toBeCloseTo(1 - w.audio);
  });
});

describe('scoreClip', () => {
  // Fast motion around 4–6 s; a big smiling face around 14–16 s.
  const mixed = makeSignals({
    durationSec: 20,
    motion: t => (t >= 4 && t <= 6 ? 0.6 : 0.03),
    faceCount: t => (t >= 14 && t <= 16 ? 1 : 0),
    faceArea: t => (t >= 14 && t <= 16 ? 0.3 : 0),
    smile: t => (t >= 14 && t <= 16 ? 0.9 : -1),
    blur: t => 400 + (t % 3) * 50, // varied but always sharp-ish
  });

  it('Action prefers the fast-motion moment', () => {
    const top = best(scoreClip(mixed, PRESETS.action));
    expect(top.startSec).toBeGreaterThanOrEqual(2);
    expect(top.startSec).toBeLessThanOrEqual(6);
  });

  it('People prefers the smiling face', () => {
    const top = best(scoreClip(mixed, PRESETS.people));
    expect(top.startSec).toBeGreaterThanOrEqual(12);
    expect(top.startSec).toBeLessThanOrEqual(16);
    expect(top.reasons).toEqual(expect.arrayContaining(['faces', 'smiles']));
  });

  it('marks the loudest moment of the clip as a cheer peak', () => {
    const s = makeSignals({
      durationSec: 20,
      peak: t => (t === 10 ? 0.95 : 0.2),
      rms: t => (t >= 9.5 && t <= 10.5 ? 0.5 : 0.05),
    });
    const windows = scoreClip(s, PRESETS.action);
    const cheer = windows.filter(w => w.reasons.includes('cheer_peak'));
    expect(cheer.length).toBeGreaterThan(0);
    expect(cheer.every(w => w.startSec <= 10 && w.endSec > 10)).toBe(true);
  });

  it('penalizes blurry windows', () => {
    const s = makeSignals({
      durationSec: 20,
      blur: t => (t < 10 ? 20 : 600), // first half blurry
      motion: () => 0.2,
    });
    const windows = scoreClip(s, PRESETS.action);
    const blurry = windows.find(w => w.startSec === 0)!;
    const sharp = windows.find(w => w.startSec === 14)!;
    expect(blurry.score).toBeLessThan(sharp.score * 0.6);
  });

  it('penalizes dark windows', () => {
    const s = makeSignals({
      durationSec: 20,
      brightness: t => (t < 10 ? 20 : 120),
    });
    const windows = scoreClip(s, PRESETS.scenic);
    const dark = windows.find(w => w.startSec === 0)!;
    const lit = windows.find(w => w.startSec === 14)!;
    expect(dark.score).toBeLessThan(lit.score);
  });

  it('scores silent clips without an audio penalty', () => {
    const silent = scoreClip(makeSignals({ hasAudio: false }), PRESETS.action);
    expect(silent.every(w => w.components.audio === null)).toBe(true);
    expect(silent.every(w => Number.isFinite(w.score))).toBe(true);
  });

  it('calls a sharp, calm, face-free shot scenic', () => {
    const s = makeSignals({
      durationSec: 20,
      blur: t => (t >= 12 ? 900 : 200),
      motion: () => 0.01,
    });
    const windows = scoreClip(s, PRESETS.scenic);
    expect(windows.some(w => w.reasons.includes('scenic'))).toBe(true);
  });

  it('keeps every score between 0 and 1', () => {
    for (const preset of Object.values(PRESETS)) {
      for (const w of scoreClip(mixed, preset)) {
        expect(w.score).toBeGreaterThanOrEqual(0);
        expect(w.score).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('faces off (Standard editing mode)', () => {
  // Same motion everywhere; a big smiling face around 14–16 s only.
  const withFaces = makeSignals({
    durationSec: 20,
    motion: t => 0.1 + (t % 4) * 0.02,
    faceCount: t => (t >= 14 && t <= 16 ? 1 : 0),
    faceArea: t => (t >= 14 && t <= 16 ? 0.3 : 0),
    smile: t => (t >= 14 && t <= 16 ? 0.9 : -1),
  });
  const noFaces = withoutFaces(withFaces);

  it('drops faces, smiles and face centres from the signals', () => {
    expect(noFaces.faceTimes).toEqual([]);
    expect(noFaces.faceCount).toEqual([]);
    expect(noFaces.smile).toEqual([]);
    expect(noFaces.faceX).toBeUndefined();
    expect(noFaces.motion).toEqual(withFaces.motion);
  });

  it('gives the faces weight to the other components', () => {
    const scored = scoreClip(noFaces, PRESETS.people);
    expect(scored.every(w => w.components.faces === null)).toBe(true);
    const c = { audio: 0.5, motion: 0.5, faces: null, quality: 0.5 };
    expect(weightedSum(c, PRESETS.people.weights)).toBeCloseTo(0.5);
  });

  it('scores the face moment no higher than without faces', () => {
    const at = (s: typeof withFaces): number =>
      scoreClip(s, PRESETS.people).find(w => w.startSec === 14)!.score;
    const base = scoreClip(noFaces, PRESETS.people);
    expect(at(withFaces)).toBeGreaterThan(at(noFaces));
    // Without faces, the face window is no better than its neighbours.
    expect(best(base).reasons).not.toContain('faces');
  });

  it('never gives faces or smiles reasons', () => {
    const reasons = scoreClip(noFaces, PRESETS.people).flatMap(w => w.reasons);
    expect(reasons).not.toContain('faces');
    expect(reasons).not.toContain('smiles');
  });

  it('a smile alone changes the score only when faces are on', () => {
    const noSmile = { ...withFaces, smile: withFaces.smile.map(() => -1) };
    const score = (s: typeof withFaces): number =>
      scoreClip(s, PRESETS.people).find(w => w.startSec === 14)!.score;
    expect(score(withFaces)).toBeGreaterThan(score(noSmile));
    expect(score(withoutFaces(withFaces))).toBeCloseTo(
      score(withoutFaces(noSmile)),
    );
  });
});

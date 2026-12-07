import { makeSignals } from '../__fixtures__/signals';
import { makeTrack } from '../__fixtures__/tracks';
import { editGrid } from '../edit';
import { findSpares } from '../moments';
import { PRESETS } from '../presets';
import { signalsForMode, withoutFaces } from '../score';
import { bestPart } from '../trim';
import { startParts, leftOutReason, sourcesOf } from '../../editing/bestParts';
import type { TimelineClip } from '../../types/timeline';

// Patent safety (CLAUDE.md §1 "Feature modes"): an edit opened in Advanced
// keeps its face data in memory; Standard must still never rank by faces.
const grid = editGrid(makeTrack(120, 120), 0);
// Faces only around 25 s; sound and motion flat, so faces decide in Advanced.
const faces = makeSignals({
  uri: 'v://a',
  durationSec: 40,
  rms: () => 0.2,
  motion: t => 0.05 + 0.01 * Math.sin(t),
  faceCount: t => (Math.abs(t - 25) < 3 ? 2 : 0),
  faceArea: t => (Math.abs(t - 25) < 3 ? 0.3 : 0),
  smile: t => (Math.abs(t - 25) < 3 ? 0.9 : -1),
});
const plain = withoutFaces(faces);
const edit: TimelineClip[] = [
  {
    id: 'a1',
    uri: 'v://a',
    inSec: 2,
    outSec: 4,
    reasons: [],
    score: 0.5,
    beatCount: 4,
    sourceDurationSec: 40,
  },
];
const people = PRESETS.people;

describe('Standard never ranks by faces, even with face data loaded', () => {
  it('signalsForMode drops faces in Standard (the default) only', () => {
    expect(signalsForMode(faces, 'standard')).toEqual(plain);
    expect(signalsForMode(faces)).toEqual(plain);
    expect(signalsForMode(faces, 'advanced')).toBe(faces);
  });

  it('Find best part: Advanced signals in Standard = no-face signals', () => {
    const bounds = { lo: 0, hi: 40 };
    expect(bestPart(faces, people, 2, bounds, 'standard')).toEqual(
      bestPart(plain, people, 2, bounds, 'advanced'),
    );
  });

  it('spares, Best parts and why-left-out: the same as without faces', () => {
    expect(findSpares(edit, [faces], people, grid, [], 4, 'standard')).toEqual(
      findSpares(edit, [plain], people, grid, [], 4, 'advanced'),
    );
    const a = startParts(edit, [faces], people, grid, undefined, 'standard');
    const b = startParts(edit, [plain], people, grid, undefined, 'advanced');
    expect(a).toEqual(b);
    const spare = a.spares[0];
    if (spare) {
      const sources = sourcesOf(a, ['v://a'], [faces]);
      expect(
        leftOutReason(spare, sources, [faces], 30, people, 'standard'),
      ).toBe(
        leftOutReason(
          spare,
          sourcesOf(b, ['v://a'], [plain]),
          [plain],
          30,
          people,
          'advanced',
        ),
      );
    }
  });

  it('Advanced does use the faces (the test would catch a no-op)', () => {
    const bounds = { lo: 0, hi: 40 };
    expect(bestPart(faces, people, 2, bounds, 'advanced')).not.toEqual(
      bestPart(faces, people, 2, bounds, 'standard'),
    );
  });
});

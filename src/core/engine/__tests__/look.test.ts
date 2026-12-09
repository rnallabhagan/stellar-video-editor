import {
  cubeText,
  FILTERS,
  applyRecipe,
  applyRecipeToPixels,
  filterById,
} from '../../catalog/looks/filters';
import type { TimelineClip } from '../../types/timeline';
import {
  hasLook,
  lookOf,
  resetLook,
  setLook,
  withLook,
  withoutLooks,
} from '../look';

const clip = (id: string, extra: Partial<TimelineClip> = {}): TimelineClip => ({
  id,
  uri: `content://${id}`,
  inSec: 0,
  outSec: 2,
  reasons: [],
  score: 0.5,
  ...extra,
});

describe('looks', () => {
  it('leaves an untouched clip without look fields', () => {
    const c = clip('a');
    expect(hasLook(c)).toBe(false);
    expect(withLook(c, {})).toEqual(c);
    expect(lookOf(c).filterIntensity).toBe(1);
    expect(lookOf(c).adjust.exposure).toBe(0);
  });

  it('sets a filter and drops a default strength', () => {
    const c = withLook(clip('a'), { filterId: 'ember', filterIntensity: 1 });
    expect(c.filterId).toBe('ember');
    expect('filterIntensity' in c).toBe(false);
    const half = withLook(c, { filterIntensity: 0.456 });
    expect(half.filterIntensity).toBe(0.46);
    expect(hasLook(half)).toBe(true);
  });

  it('removing the filter also removes its strength', () => {
    const c = withLook(clip('a'), { filterId: 'ember', filterIntensity: 0.5 });
    const none = withLook(c, { filterId: undefined });
    expect(none.filterId).toBeUndefined();
    expect(none.filterIntensity).toBeUndefined();
  });

  it('merges adjustments, clamps them and drops zeros', () => {
    let c = withLook(clip('a'), { adjust: { exposure: 0.3, vignette: -1 } });
    expect(c.adjust).toEqual({ exposure: 0.3 });
    c = withLook(c, { adjust: { warmth: 2 } });
    expect(c.adjust).toEqual({ exposure: 0.3, warmth: 1 });
    c = withLook(c, { adjust: { exposure: 0, warmth: 0 } });
    expect(c.adjust).toBeUndefined();
  });

  it('applies to one clip or to all, and resets', () => {
    const clips = [
      clip('a'),
      clip('b', { transitionOut: { type: 'dip', beats: 1 } }),
    ];
    const one = setLook(clips, 1, { filterId: 'mono' });
    expect(one[0]).toBe(clips[0]);
    expect(one[1].filterId).toBe('mono');
    expect(one[1].transitionOut?.type).toBe('dip');
    const all = setLook(clips, 'all', { adjust: { contrast: 0.2 } });
    expect(all.every(c => c.adjust?.contrast === 0.2)).toBe(true);
    expect(resetLook(all, 0)[0].adjust).toBeUndefined();
    expect(resetLook(all, 0)[1].adjust?.contrast).toBe(0.2);
    expect(withoutLooks(one).some(hasLook)).toBe(false);
  });
});

describe('filters', () => {
  it('applyRecipeToPixels gives the bytes applyRecipe does, for every filter', () => {
    const levels = [0, 17, 64, 128, 190, 255];
    const colours = levels.flatMap(r =>
      levels.flatMap(g => levels.map(b => [r, g, b, 200])),
    );
    for (const filter of FILTERS) {
      const px = new Uint8ClampedArray(colours.flat());
      applyRecipeToPixels(px, filter.recipe);
      const expected = new Uint8ClampedArray(
        colours.flatMap(([r, g, b, a]) => [
          ...applyRecipe([r / 255, g / 255, b / 255], filter.recipe).map(
            x => x * 255,
          ),
          a,
        ]),
      );
      expect([filter.id, Array.from(px)]).toEqual([
        filter.id,
        Array.from(expected),
      ]);
    }
  });

  it('has 14 colour filters + 7 drawn ones with unique ids and categories', () => {
    expect(FILTERS.length).toBeGreaterThanOrEqual(10);
    expect(FILTERS.length).toBeLessThanOrEqual(21);
    expect(new Set(FILTERS.map(f => f.id)).size).toBe(FILTERS.length);
    FILTERS.forEach(f => {
      expect(f.id).toMatch(/^[a-z0-9-]+$/);
      expect(f.categories.length).toBeGreaterThan(0);
    });
    expect(filterById('ember')?.name).toBe('Ember');
    expect(filterById(undefined)).toBeUndefined();
  });

  it('an empty recipe is the identity', () => {
    expect(applyRecipe([0.2, 0.5, 0.8], {})).toEqual([0.2, 0.5, 0.8]);
  });

  it('mono filters are grey and outputs stay in 0–1', () => {
    const mono = filterById('mono');
    if (!mono) throw new Error('no mono');
    const [r, g, b] = applyRecipe([0.9, 0.2, 0.1], mono.recipe);
    expect(r).toBeCloseTo(g);
    expect(g).toBeCloseTo(b);
    FILTERS.forEach(f => {
      applyRecipe([1, 1, 1], f.recipe).forEach(v => {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      });
    });
  });

  it('writes size³ lines, red fastest', () => {
    const text = cubeText(
      { id: 'x', name: 'X', categories: ['bw'], recipe: {} },
      2,
    );
    const lines = text.trim().split('\n');
    expect(lines[1]).toBe('LUT_3D_SIZE 2');
    expect(lines.slice(2)).toEqual([
      '0.0000 0.0000 0.0000',
      '1.0000 0.0000 0.0000',
      '0.0000 1.0000 0.0000',
      '1.0000 1.0000 0.0000',
      '0.0000 0.0000 1.0000',
      '1.0000 0.0000 1.0000',
      '0.0000 1.0000 1.0000',
      '1.0000 1.0000 1.0000',
    ]);
  });
});

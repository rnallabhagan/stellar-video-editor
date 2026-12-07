import type { TextOverlay } from '../../types/timeline';
import { LAYOUT_TEXT_STYLES, TEXT_STYLES } from '../../catalog/text/styles';
import {
  letterPoseAt,
  textMotionAt,
  textMotionsFor,
  textSettledSec,
  updateText,
} from '../text';
import {
  autoBigWord,
  BIG_WORD_SCALE,
  circleLayout,
  spiralLayout,
  SPLIT_BIG_SCALE,
  splitLayout,
  stackLayout,
  stackLinesOf,
  STACK_WIDTH_EM,
  stepsLayout,
  textLayoutAt,
  waveLayout,
} from '../textLayout';

// A monospace stand-in for the renderer's font: every letter 0.5 em.
const mono = (s: string): number => [...s].length * 0.5;

const text = (patch: Partial<TextOverlay>): TextOverlay => ({
  id: 't1',
  kind: 'text',
  text: 'you are looking for top tier',
  startSec: 1,
  endSec: 5,
  x: 0.5,
  y: 0.5,
  styleId: 'circle',
  ...patch,
});
const dist = (p: { xEm: number; yEm: number }): number =>
  Math.hypot(p.xEm, p.yEm);

describe('circleLayout', () => {
  const rest = text({ animation: 'none' });

  it('puts every letter on the ring, centred on the top and upright to it', () => {
    const f = circleLayout(rest, 3, mono);
    expect(f.pieces.map(p => p.text).join('')).toBe('youarelookingfortoptier');
    // Plain letters (scale 1 × fit) all sit the same distance out.
    const plain = f.pieces.filter(p => p.scale < 1.01);
    const r = dist(plain[0]);
    for (const p of plain) expect(dist(p)).toBeCloseTo(r, 6);
    // Symmetric about the top: first left of centre, last right.
    expect(f.pieces[0].xEm).toBeLessThan(0);
    expect(f.pieces[f.pieces.length - 1].xEm).toBeGreaterThan(0);
    // Tangent: a letter at angle θ turns θ + 90°.
    for (const p of f.pieces) {
      const deg = (Math.atan2(p.yEm, p.xEm) * 180) / Math.PI;
      const turn = (((p.rotateDeg - deg - 90) % 360) + 360) % 360;
      expect(Math.min(turn, 360 - turn)).toBeLessThan(1e-6);
    }
  });

  it('makes the longest word big, or the chosen one, or none', () => {
    expect(autoBigWord(['you', 'are', 'looking', 'tier'])).toBe(2);
    expect(autoBigWord(['solo'])).toBe(-1);
    const big = (o: TextOverlay): string =>
      circleLayout(o, 3, mono)
        .pieces.filter(
          (p, _i, all) => p.scale > Math.min(...all.map(q => q.scale)) * 1.5,
        )
        .map(p => p.text)
        .join('');
    expect(big(rest)).toBe('looking');
    expect(big(text({ animation: 'none', circle: { bigWord: 5 } }))).toBe(
      'tier',
    );
    expect(big(text({ animation: 'none', circle: { bigWord: -1 } }))).toBe('');
    const f = circleLayout(rest, 3, mono);
    const scales = f.pieces.map(p => p.scale);
    expect(Math.max(...scales) / Math.min(...scales)).toBeCloseTo(
      BIG_WORD_SCALE,
      6,
    );
  });

  it('shrinks long text into the arc and keeps short text natural', () => {
    const short = circleLayout(
      text({ animation: 'none', text: 'hi there' }),
      3,
      mono,
    );
    expect(
      short.pieces.every(p => p.scale === 1 || p.scale === BIG_WORD_SCALE),
    ).toBe(true);
    const long = circleLayout(
      text({
        animation: 'none',
        text: 'a '.repeat(50) + 'end',
        circle: { span: 90 },
      }),
      3,
      mono,
    );
    expect(long.pieces[0].scale).toBeLessThan(1);
    // Spread over at most the 90° arc about the top.
    for (const p of long.pieces) {
      const deg = (Math.atan2(p.yEm, p.xEm) * 180) / Math.PI;
      expect(Math.abs(deg + 90)).toBeLessThanOrEqual(45 + 1e-6);
    }
  });

  it('spreads a full ring evenly all round, a word gap at the seam', () => {
    const f = circleLayout(
      text({ animation: 'none', text: 'abcdefgh', circle: { span: 360 } }),
      3,
      mono,
    );
    const degs = f.pieces.map(p => (Math.atan2(p.yEm, p.xEm) * 180) / Math.PI);
    const steps = degs
      .slice(1)
      .map((d, i) => (((d - degs[i]) % 360) + 360) % 360);
    for (const s of steps) expect(s).toBeCloseTo(steps[0], 6);
    const seam = (((degs[0] - degs[7]) % 360) + 360) % 360;
    expect(seam).toBeGreaterThan(steps[0]);
    expect(seam + 7 * steps[0]).toBeCloseTo(360, 6);
  });

  it('runs along the bottom reading left to right', () => {
    const f = circleLayout(
      text({ animation: 'none', text: 'abc def', circle: { bottom: true } }),
      3,
      mono,
    );
    expect(f.pieces[0].xEm).toBeLessThan(f.pieces[5].xEm);
    for (const p of f.pieces) expect(p.yEm).toBeGreaterThan(0);
  });

  it('draws on along the arc: none at the start, the first letters first, all by 1.2 s', () => {
    const o = text({ animation: 'drawOn' });
    expect(circleLayout(o, 1, mono).pieces.every(p => p.alpha === 0)).toBe(
      true,
    );
    expect(circleLayout(o, 1, mono).accent?.endDeg).toBe(
      circleLayout(o, 1, mono).accent?.startDeg,
    );
    const mid = circleLayout(o, 1.6, mono).pieces;
    expect(mid[0].alpha).toBe(1);
    expect(mid[mid.length - 1].alpha).toBe(0);
    const done = circleLayout(o, 2.3, mono);
    expect(done.pieces.every(p => p.alpha === 1)).toBe(true);
    expect(done.pieces).toEqual(circleLayout(rest, 2.3, mono).pieces);
  });

  it('flies letters in along the ring and spins slowly', () => {
    const fly = text({ animation: 'flyPath' });
    const atRest = circleLayout(rest, 3, mono).pieces;
    const early = circleLayout(fly, 1.1, mono).pieces;
    expect(early[0].xEm).not.toBeCloseTo(atRest[0].xEm, 3);
    expect(dist(early[0])).toBeCloseTo(dist(atRest[0]), 6);
    expect(circleLayout(fly, 4, mono).pieces).toEqual(atRest);

    const spin = text({ animation: 'spin' });
    const a = circleLayout(spin, 2, mono).pieces[0];
    const b = circleLayout(spin, 3, mono).pieces[0];
    expect(b.rotateDeg - a.rotateDeg).toBeCloseTo(20, 6);
  });

  it('defaults to Draw on, with the accent shown', () => {
    const f = circleLayout(text({}), 1, mono);
    expect(f.pieces.every(p => p.alpha === 0)).toBe(true);
    expect(circleLayout(text({}), 4, mono).accent?.alpha).toBe(1);
    expect(
      circleLayout(text({ circle: { accent: false } }), 4, mono).accent,
    ).toBeNull();
  });
});

describe('stackLayout', () => {
  const stack = (patch: Partial<TextOverlay>): TextOverlay =>
    text({
      styleId: 'stack',
      text: 'The world isn’t more creative.',
      ...patch,
    });

  it('splits words into lines, short words sharing', () => {
    expect(stackLinesOf('The world isn’t more creative.')).toEqual([
      'The world',
      'isn’t',
      'more',
      'creative.',
    ]);
    expect(stackLinesOf('one line\n  two  ')).toEqual(['one line', 'two']);
  });

  it('sizes lines to one width (short lines big), stacked tight from the top', () => {
    const f = stackLayout(stack({ animation: 'none' }), 3, mono);
    expect(f.pieces.map(p => p.text)).toEqual([
      'The',
      'world',
      'isn’t',
      'more',
      'creative.',
    ]);
    const more = f.pieces[3];
    const creative = f.pieces[4];
    expect(more.scale).toBeGreaterThan(creative.scale);
    // 'more' (4 letters × 0.5 em) fills STACK_WIDTH_EM.
    expect(more.scale * 2).toBeCloseTo(STACK_WIDTH_EM, 6);
    expect(f.widthEm).toBeCloseTo(STACK_WIDTH_EM, 6);
    // Lines go down the page, centred as a block.
    const ys = [f.pieces[0], f.pieces[2], more, creative].map(p => p.yEm);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(ys[0]).toBeLessThan(0);
    expect(ys[3]).toBeGreaterThan(0);
    // Tight: the gap between centres is less than the line's size.
    expect(ys[3] - ys[2]).toBeLessThan((more.scale + creative.scale) / 2);
  });

  it('takes a size the user set for a line', () => {
    const f = stackLayout(
      stack({ animation: 'none', stack: { sizes: [0, 0, 0, 2] } }),
      3,
      mono,
    );
    expect(f.pieces[4].scale).toBe(2);
  });

  it('slams lines one after another from 1.4× with a settle', () => {
    const o = stack({ animation: 'slam' });
    const at = (sec: number): number[] =>
      stackLayout(o, sec, mono).pieces.map(p => p.alpha);
    const rest = stackLayout(stack({ animation: 'none' }), 3, mono).pieces;
    const first = stackLayout(o, 1, mono).pieces[0];
    expect(first.scale / rest[0].scale).toBeCloseTo(1.4, 6);
    expect(at(1.1)[0]).toBe(1);
    expect(at(1.1)[4]).toBe(0);
    // Settles a touch under 1× before landing.
    const mids = [1.2, 1.25, 1.3].map(
      s => stackLayout(o, s, mono).pieces[0].scale / rest[0].scale,
    );
    expect(Math.min(...mids)).toBeLessThan(1);
    expect(stackLayout(o, 3, mono).pieces).toEqual(rest);
  });

  it('pops word by word and slides lines from alternate sides', () => {
    const pop = stackLayout(stack({ animation: 'popWord' }), 1.1, mono).pieces;
    expect(pop[0].alpha).toBeGreaterThan(pop[1].alpha);
    const slide = stackLayout(
      stack({ animation: 'slideAlt' }),
      1.05,
      mono,
    ).pieces;
    const rest = stackLayout(stack({ animation: 'none' }), 3, mono).pieces;
    expect(slide[0].xEm).toBeLessThan(rest[0].xEm);
    expect(slide[2].xEm).toBeGreaterThan(rest[2].xEm);
  });
});

describe('layout styles', () => {
  it('only Circle and Stack lay out; each offers its own animations', () => {
    expect(textLayoutAt(text({ styleId: 'marquee' }), 2, mono)).toBeNull();
    expect(textMotionsFor('circle')).toEqual([
      'none',
      'fade',
      'drawOn',
      'flyPath',
      'spin',
    ]);
    expect(textMotionsFor('stack')).toEqual([
      'none',
      'fade',
      'slam',
      'popWord',
      'slideAlt',
    ]);
    expect(textMotionsFor('marquee')).toContain('twist');
  });

  it('drops an animation the new style does not offer, and empty settings', () => {
    const o = text({ styleId: 'marquee', animation: 'twist' });
    const [toCircle] = updateText([o], 't1', { styleId: 'circle' });
    expect(toCircle.animation).toBeUndefined();
    const [fade] = updateText([{ ...o, animation: 'fade' }], 't1', {
      styleId: 'stack',
    });
    expect(fade.animation).toBe('fade');
    const [tidy] = updateText([text({})], 't1', {
      circle: { radius: undefined },
    });
    expect(tidy.circle).toBeUndefined();
  });
});

describe('waveLayout', () => {
  const wave = (patch: Partial<TextOverlay>): TextOverlay =>
    text({ styleId: 'wave', text: 'ride the swell', ...patch });

  it('puts letters on a sine path, turned to its slope', () => {
    const f = waveLayout(
      wave({ animation: 'none', wave: { amplitude: 1, wavelength: 4 } }),
      3,
      mono,
    );
    expect(f.pieces.map(p => p.text).join('')).toBe('ridetheswell');
    for (const p of f.pieces) {
      const k = (2 * Math.PI) / 4;
      expect(p.yEm).toBeCloseTo(-Math.sin(k * p.xEm), 6);
      expect(p.rotateDeg).toBeCloseTo(
        (Math.atan(-k * Math.cos(k * p.xEm)) * 180) / Math.PI,
        6,
      );
    }
    // Centred on the anchor.
    const xs = f.pieces.map(p => p.xEm);
    expect(xs[0] + xs[xs.length - 1]).toBeCloseTo(0, 6);
  });

  it('ripples through and rises in', () => {
    const a = waveLayout(wave({ animation: 'ripple' }), 2, mono).pieces[3];
    const b = waveLayout(wave({ animation: 'ripple' }), 2.3, mono).pieces[3];
    expect(a.xEm).toBe(b.xEm);
    expect(a.yEm).not.toBeCloseTo(b.yEm, 3);
    const rise = waveLayout(wave({ animation: 'riseIn' }), 1.1, mono).pieces;
    const rest = waveLayout(wave({ animation: 'none' }), 1.1, mono).pieces;
    expect(rise[0].yEm).toBeGreaterThan(rest[0].yEm);
    expect(rise[rise.length - 1].alpha).toBe(0);
    expect(waveLayout(wave({ animation: 'riseIn' }), 3, mono).pieces).toEqual(
      rest,
    );
  });
});

describe('spiralLayout', () => {
  const spiral = (patch: Partial<TextOverlay>): TextOverlay =>
    text({ styleId: 'spiral', text: 'down the rabbit hole we go', ...patch });

  it('runs inwards from the top, letters shrinking with the radius', () => {
    const f = spiralLayout(spiral({ animation: 'none' }), 3, mono);
    const first = f.pieces[0];
    expect(first.xEm).toBeLessThan(0.5);
    expect(first.yEm).toBeLessThan(0);
    const rs = f.pieces.map(p => Math.hypot(p.xEm, p.yEm));
    for (let i = 1; i < rs.length; i++) expect(rs[i]).toBeLessThan(rs[i - 1]);
    const scales = f.pieces.map(p => p.scale);
    for (let i = 1; i < scales.length; i++)
      expect(scales[i]).toBeLessThan(scales[i - 1]);
  });

  it('shrinks long text to end inside the turns', () => {
    const long = spiralLayout(
      spiral({
        animation: 'none',
        text: 'word '.repeat(40),
        spiral: { turns: 1 },
      }),
      3,
      mono,
    );
    expect(long.pieces[0].scale).toBeLessThan(1);
    // Turned at most about one turn past the start.
    const last = long.pieces[long.pieces.length - 1];
    expect(last.rotateDeg).toBeLessThanOrEqual(360 + 1e-6);
  });

  it('unwinds from the outside in and spins', () => {
    const mid = spiralLayout(spiral({ animation: 'unwind' }), 1.6, mono).pieces;
    expect(mid[0].alpha).toBe(1);
    expect(mid[mid.length - 1].alpha).toBe(0);
    const a = spiralLayout(spiral({ animation: 'spin' }), 2, mono).pieces[0];
    const b = spiralLayout(spiral({ animation: 'spin' }), 3, mono).pieces[0];
    expect(b.rotateDeg - a.rotateDeg).toBeCloseTo(20, 6);
  });
});

describe('stepsLayout', () => {
  const steps = (patch: Partial<TextOverlay>): TextOverlay =>
    text({ styleId: 'steps', text: 'one step at a time', ...patch });

  it('gives each word a line, stepping right, big and small in turn', () => {
    const f = stepsLayout(
      steps({ animation: 'none', steps: { shift: 1 } }),
      3,
      mono,
    );
    expect(f.pieces.map(p => p.scale)).toEqual([1.3, 0.85, 1.3, 0.85, 1.3]);
    const lefts = f.pieces.map(
      p => p.xEm - (p.text.length * 0.5 * p.scale) / 2,
    );
    for (let i = 1; i < lefts.length; i++)
      expect(lefts[i] - lefts[i - 1]).toBeCloseTo(1, 6);
    for (let i = 1; i < f.pieces.length; i++)
      expect(f.pieces[i].yEm).toBeGreaterThan(f.pieces[i - 1].yEm);
  });

  it('steps in from the left and drops in from above', () => {
    const rest = stepsLayout(steps({ animation: 'none' }), 3, mono).pieces;
    const inn = stepsLayout(steps({ animation: 'stepIn' }), 1.05, mono).pieces;
    expect(inn[0].xEm).toBeLessThan(rest[0].xEm);
    expect(inn[4].alpha).toBe(0);
    const drop = stepsLayout(steps({ animation: 'drop' }), 1.05, mono).pieces;
    expect(drop[0].yEm).toBeLessThan(rest[0].yEm);
    expect(stepsLayout(steps({ animation: 'drop' }), 3, mono).pieces).toEqual(
      rest,
    );
  });
});

describe('splitLayout', () => {
  const split = (patch: Partial<TextOverlay>): TextOverlay =>
    text({ styleId: 'split', text: 'go big or go home', ...patch });

  it('alternates words left and right, the big word across the middle', () => {
    const f = splitLayout(
      split({ animation: 'none', split: { bigWord: 1 } }),
      3,
      mono,
    );
    const [go, big, or, go2, home] = f.pieces;
    expect(big.text).toBe('big');
    expect(big.scale).toBe(SPLIT_BIG_SCALE);
    expect(big.xEm).toBe(0);
    // Left edge, right edge, left edge…
    const left = (p: typeof go): number =>
      p.xEm - (p.text.length * 0.5 * p.scale) / 2;
    const right = (p: typeof go): number =>
      p.xEm + (p.text.length * 0.5 * p.scale) / 2;
    expect(left(go)).toBeCloseTo(-f.widthEm / 2, 6);
    expect(right(or)).toBeCloseTo(f.widthEm / 2, 6);
    expect(left(go2)).toBeCloseTo(-f.widthEm / 2, 6);
    expect(right(home)).toBeCloseTo(f.widthEm / 2, 6);
    // The longest word by default.
    expect(
      splitLayout(split({ animation: 'none' }), 3, mono).pieces[5 - 1].scale,
    ).toBe(SPLIT_BIG_SCALE);
  });

  it('slides apart from the centre and pops word by word', () => {
    const slide = splitLayout(
      split({ animation: 'slideApart' }),
      1.02,
      mono,
    ).pieces;
    const rest = splitLayout(split({ animation: 'none' }), 3, mono).pieces;
    expect(Math.abs(slide[0].xEm)).toBeLessThan(Math.abs(rest[0].xEm));
    const pop = splitLayout(split({ animation: 'popWord' }), 1.1, mono).pieces;
    expect(pop[0].alpha).toBeGreaterThan(pop[4].alpha);
  });

  it('offers each style its own animations', () => {
    expect(textMotionsFor('wave')).toEqual([
      'none',
      'fade',
      'ripple',
      'riseIn',
    ]);
    expect(textMotionsFor('spiral')).toEqual([
      'none',
      'fade',
      'unwind',
      'spin',
    ]);
    expect(textMotionsFor('steps')).toEqual(['none', 'fade', 'stepIn', 'drop']);
    expect(textMotionsFor('split')).toEqual([
      'none',
      'fade',
      'slideApart',
      'popWord',
    ]);
    expect(textLayoutAt(split({}), 2, mono)?.pieces.length).toBe(5);
  });
});

describe('textSettledSec', () => {
  it('shows every style fully, whatever its animation (paused editor frame)', () => {
    const ids = [...TEXT_STYLES, ...LAYOUT_TEXT_STYLES].map(s => s.id);
    for (const styleId of ids) {
      for (const animation of textMotionsFor(styleId)) {
        const o = text({ styleId, animation, startSec: 2, endSec: 5 });
        const at = textSettledSec(o);
        const block = textMotionAt(o, at);
        expect([styleId, animation, block.alpha, block.reveal]).toEqual([
          styleId,
          animation,
          1,
          1,
        ]);
        const frame = textLayoutAt(o, at, mono);
        for (const p of frame?.pieces ?? []) {
          expect([styleId, animation, p.alpha]).toEqual([
            styleId,
            animation,
            1,
          ]);
        }
        const count = o.text.length;
        for (let i = 0; i < count; i++) {
          expect(letterPoseAt(o, at, i, count).alpha).toBe(1);
        }
      }
    }
  });

  it('stays inside a short text, before its fade out', () => {
    expect(textSettledSec({ startSec: 1, endSec: 1.5 })).toBeCloseTo(1.19, 6);
    expect(textSettledSec({ startSec: 1, endSec: 9 })).toBeCloseTo(2.8, 6);
  });
});

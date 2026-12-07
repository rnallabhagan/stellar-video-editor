import type { AudioPiece } from '../audioPlan';
import { piecesIn, soundWindows } from '../soundChunks';

describe('soundWindows', () => {
  it('cuts the edit into back-to-back windows of whole samples', () => {
    const w = soundWindows(25.5, 48000, 10);
    expect(w.map(x => x.frames)).toEqual([480000, 480000, 264000]);
    expect(w[1].fromSec).toBe(w[0].toSec);
    expect(w[2].toSec).toBeCloseTo(25.5, 9);
    expect(w.reduce((n, x) => n + x.frames, 0)).toBe(Math.ceil(25.5 * 48000));
  });

  it('keeps any length to small windows (12 min: 72 of 10 s)', () => {
    const w = soundWindows(12 * 60, 48000, 10);
    expect(w).toHaveLength(72);
    expect(Math.max(...w.map(x => x.frames))).toBe(480000);
  });
});

describe('piecesIn', () => {
  const piece = (
    atSec: number,
    fromSec: number,
    toSec: number,
  ): AudioPiece => ({
    kind: 'clip',
    uri: 'a',
    fromSec,
    toSec,
    atSec,
    curve: [],
  });

  it('gives each piece heard in the window and the source span it needs', () => {
    // Plays source 5–25 s from edit 3 s (until edit 23 s).
    const p = piece(3, 5, 25);
    expect(piecesIn([p], 0, 10)).toEqual([{ piece: p, srcFrom: 5, srcTo: 12 }]);
    expect(piecesIn([p], 10, 20)).toEqual([
      { piece: p, srcFrom: 12, srcTo: 22 },
    ]);
    expect(piecesIn([p], 20, 30)).toEqual([
      { piece: p, srcFrom: 22, srcTo: 25 },
    ]);
    expect(piecesIn([p], 23, 30)).toEqual([]);
    expect(piecesIn([piece(10, 0, 5)], 0, 10)).toEqual([]);
  });
});

import { gridFromHints } from '../hints';

const every = (gap: number, count: number, from = 0): number[] =>
  Array.from(
    { length: count },
    (_, i) => Math.round((from + i * gap) * 1000) / 1000,
  );

describe('gridFromHints', () => {
  it('uses the host’s beats, with every 4th beat a downbeat by default', () => {
    const beats = every(0.5, 16);
    const result = gridFromHints({ beats }, 30);
    expect(result).toEqual({
      grid: {
        bpm: 120,
        beats,
        downbeats: [0, 2, 4, 6],
        durationSec: 30,
        confidence: 1,
        loudness: [],
      },
    });
  });

  it('snaps downbeats to the nearest beat and keeps a given bpm', () => {
    const beats = every(0.5, 16, 0.1);
    const result = gridFromHints(
      { beats, downbeats: [0.12, 1.09, 5], bpm: 119.8 },
      30,
    );
    expect('grid' in result && result.grid.downbeats).toEqual([0.1, 1.1]);
    expect('grid' in result && result.grid.bpm).toBe(119.8);
  });

  it('drops beats past the end of the song', () => {
    const result = gridFromHints({ beats: every(0.5, 40) }, 10);
    expect('grid' in result && result.grid.beats.at(-1)).toBe(10);
  });

  it.each([
    [{ beats: 'x' }, 'not a list'],
    [{ beats: [0, 1, 'a', 3] }, 'beat 2 is not a time'],
    [{ beats: [0, 1, -2] }, 'beat 2 is not a time'],
    [{ beats: [0, 1, 1, 2, 3, 4, 5, 6, 7] }, 'ascending order at 2'],
    [{ beats: [0, 1, 2] }, 'only 3 beats'],
    [{ beats: every(0.5, 16), downbeats: [0.27] }, 'no downbeat is on a beat'],
  ])('refuses %j', (hints, problem) => {
    const result = gridFromHints(hints as never, 30);
    expect('problem' in result && result.problem).toContain(problem);
  });
});

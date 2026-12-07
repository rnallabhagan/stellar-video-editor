import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import { createEditStore } from 'stellar-core/state/editStore';
import { etaText } from '../eta';
import { ROW_BARS, clipTitle, makingRows } from '../makingRows';

const lively = (uri: string, durationSec: number) =>
  makeSignals({
    uri,
    durationSec,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t)),
    rms: t => 0.1 + 0.2 * Math.max(0, Math.cos(t / 3)),
  });

describe('Best parts found rows', () => {
  it('done, skipped, being read and waiting rows, in pick order', () => {
    const beach = lively('media:beach', 60);
    const edit = createEditStore();
    edit
      .getState()
      .startNew(['media:beach', 'media:x', 'media:cake', 'media:y']);
    edit.getState().setSignals([beach]);
    const rows = makingRows(
      {
        uris: ['media:beach', 'media:x', 'media:cake', 'media:y'],
        read: { 0: beach },
        doneCount: 2,
        status: 'reading',
      },
      edit.getState().timeline,
      'action',
    );
    expect(rows.map(r => r.state)).toEqual([
      'done',
      'skipped',
      'now',
      'pending',
    ]);

    const [done] = rows;
    expect(done.bars.length).toBeLessThanOrEqual(ROW_BARS);
    expect(done.picked).toHaveLength(done.bars.length);
    const picks = edit.getState().timeline?.clips.length ?? 0;
    expect(done.picks).toBe(picks);
    expect(picks).toBeGreaterThan(0);
    expect(done.picked.some(Boolean)).toBe(true);
    expect(rows[2]).toMatchObject({ bars: [], picks: null });
  });

  it('nothing is "being read" once reading has finished', () => {
    const rows = makingRows(
      { uris: ['a', 'b'], read: {}, doneCount: 1, status: 'finishing' },
      null,
      'action',
    );
    expect(rows.map(r => r.state)).toEqual(['skipped', 'pending']);
  });

  it('titles drop the file extension', () => {
    expect(clipTitle('Beach run.mp4')).toBe('Beach run');
    expect(clipTitle('.hidden')).toBe('.hidden');
    expect(clipTitle('no-extension')).toBe('no-extension');
  });

  it('time left is rounded so it doesn’t flicker', () => {
    expect(etaText(null)).toBe('estimating time…');
    expect(etaText(5)).toBe('almost done');
    expect(etaText(12.4)).toBe('about 10 s left');
    expect(etaText(13)).toBe('about 15 s left');
    expect(etaText(150)).toBe('about 3 minutes left');
    expect(etaText(60 * 1.2 * 1.5)).toBe('about 2 minutes left');
  });
});

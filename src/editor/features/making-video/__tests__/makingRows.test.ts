import { clipStates, clipTitle } from '../makingRows';

describe('Clips while the edit is made', () => {
  it('done, skipped, being read and waiting, in pick order', () => {
    const states = clipStates({
      uris: ['media:beach', 'media:x', 'media:cake', 'media:y'],
      // Only "read" holds signals; the fixture's shape doesn't matter here.
      read: { 0: {} as never },
      doneCount: 2,
      status: 'reading',
    });
    expect(states).toEqual(['done', 'skipped', 'now', 'pending']);
  });

  it('nothing is "being read" once reading has finished', () => {
    const states = clipStates({
      uris: ['a', 'b'],
      read: {},
      doneCount: 1,
      status: 'finishing',
    });
    expect(states).toEqual(['skipped', 'pending']);
  });

  it('titles drop the file extension', () => {
    expect(clipTitle('Beach run.mp4')).toBe('Beach run');
    expect(clipTitle('.hidden')).toBe('.hidden');
    expect(clipTitle('no-extension')).toBe('no-extension');
  });
});

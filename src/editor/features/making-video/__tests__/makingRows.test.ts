import { clipStates, clipTitle } from '../makingRows';

describe('Clips while the edit is made', () => {
  it('done, skipped, being read (two at once) and waiting, in pick order', () => {
    const states = clipStates({
      uris: ['media:beach', 'media:x', 'media:cake', 'media:dog', 'media:y'],
      // Only "read" holds signals; the fixture's shape doesn't matter here.
      read: { 0: {} as never },
      skippedAt: { 1: true },
      reading: { 2: 0.4, 3: 0 },
    });
    expect(states).toEqual(['done', 'skipped', 'now', 'now', 'pending']);
  });

  it('titles drop the file extension', () => {
    expect(clipTitle('Beach run.mp4')).toBe('Beach run');
    expect(clipTitle('.hidden')).toBe('.hidden');
    expect(clipTitle('no-extension')).toBe('no-extension');
  });
});

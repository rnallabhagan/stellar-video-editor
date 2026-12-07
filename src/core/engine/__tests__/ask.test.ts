import { parseAsk, stepLength } from '../ask';

describe('parseAsk', () => {
  it.each([
    ['Make it 15 s', { kind: 'length', sec: 15 }],
    ['30 seconds please', { kind: 'length', sec: 30 }],
    ['make it a minute', { kind: 'length', sec: 60 }],
    ['Make it shorter', { kind: 'shorter' }],
    ['a bit longer', { kind: 'longer' }],
    ['More faces', { kind: 'style', preset: 'people' }],
    ['calmer', { kind: 'style', preset: 'scenic' }],
    ['more action!', { kind: 'style', preset: 'action' }],
    ['Make it wide', { kind: 'shape', aspect: '16:9' }],
    ['for YouTube', { kind: 'shape', aspect: '16:9' }],
    ['square', { kind: 'shape', aspect: '1:1' }],
    ['vertical for stories', { kind: 'shape', aspect: '9:16' }],
    ['a wide view', { kind: 'shape', aspect: '16:9' }],
    ['Change the music', { kind: 'music' }],
    ['different song', { kind: 'music' }],
    ['undo that', { kind: 'undo' }],
  ])('%s', (text, expected) => {
    expect(parseAsk(text)).toEqual(expected);
  });

  it.each(['', '   ', 'end on the sunset', 'fewer shaky shots', '45 s'])(
    'nothing for “%s”',
    text => {
      expect(parseAsk(text)).toBeNull();
    },
  );
});

describe('stepLength', () => {
  it('moves one length and stops at the ends', () => {
    expect(stepLength(30, 'shorter')).toBe(15);
    expect(stepLength(30, 'longer')).toBe(60);
    expect(stepLength(15, 'shorter')).toBeNull();
    expect(stepLength(60, 'longer')).toBeNull();
  });
});

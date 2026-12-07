import { analysisKey } from '../analysisKey';

describe('analysisKey', () => {
  it('joins uri, size, date and version', () => {
    expect(analysisKey('content://a', 100, 200, 3)).toBe(
      'content://a|100|200|3',
    );
  });

  it('marks unknown size and date with ?', () => {
    expect(analysisKey('content://a', null, null, 3)).toBe('content://a|?|?|3');
  });

  it('changes when the analyzer version changes', () => {
    expect(analysisKey('u', 1, 2, 3)).not.toBe(analysisKey('u', 1, 2, 4));
  });
});

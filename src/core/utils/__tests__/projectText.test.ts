import {
  MAX_TITLE_LENGTH,
  cleanTitle,
  copyTitle,
  defaultProjectTitle,
  editStatus,
  newProjectId,
  projectMeta,
  relativeDay,
  relativeTime,
  shortDate,
} from '../projectText';

const at = (y: number, m: number, d: number, h = 12): number =>
  new Date(y, m - 1, d, h).getTime();

describe('defaultProjectTitle', () => {
  it('uses month and day', () => {
    expect(defaultProjectTitle(at(2026, 11, 12))).toBe('Nov 12 edit');
  });
});

describe('relativeDay', () => {
  const now = at(2026, 11, 12, 9);
  it.each([
    [at(2026, 11, 12, 1), 'today'],
    [at(2026, 11, 11, 23), 'yesterday'],
    [at(2026, 11, 10), '2 days ago'],
    [at(2026, 11, 5), 'last week'],
    [at(2026, 10, 22), '3 weeks ago'],
    [at(2026, 9, 2), 'Sep 2'],
  ])('%#', (then, expected) => {
    expect(relativeDay(then, now)).toBe(expected);
  });
});

describe('relativeTime', () => {
  const now = at(2026, 11, 12, 9);
  const MIN = 60_000;
  it.each([
    [now - 20_000, 'just now'],
    [now - 5 * MIN, '5 min ago'],
    [now - 2 * 60 * MIN - 5 * MIN, '2 h ago'],
    [now - 23 * 60 * MIN, '23 h ago'],
    [at(2026, 11, 10), '2 days ago'],
  ])('%#', (then, expected) => {
    expect(relativeTime(then, now)).toBe(expected);
  });
});

describe('shortDate', () => {
  it('is month and day', () => {
    expect(shortDate(at(2026, 11, 18))).toBe('Nov 18');
  });
});

describe('editStatus', () => {
  it('is Draft until the first export', () => {
    expect(editStatus(undefined)).toBe('Draft');
    expect(editStatus(at(2026, 11, 18))).toBe('Exported');
  });
});

describe('projectMeta', () => {
  it('matches the Recent edits line', () => {
    const now = at(2026, 11, 12);
    expect(projectMeta(8, 'action', at(2026, 11, 10), now)).toBe(
      '8 clips · Action · 2 days ago',
    );
    expect(projectMeta(1, 'people', now, now)).toBe('1 clip · People · today');
  });
});

describe('newProjectId', () => {
  it('is unique per call', () => {
    expect(newProjectId(1)).not.toBe(newProjectId(1));
  });
});

describe('cleanTitle', () => {
  it('tidies spaces and cuts long titles', () => {
    expect(cleanTitle('  Coast   weekend ')).toBe('Coast weekend');
    expect(cleanTitle('x'.repeat(80))).toBe('x'.repeat(MAX_TITLE_LENGTH));
  });

  it('is null when nothing is left', () => {
    expect(cleanTitle('   ')).toBeNull();
    expect(cleanTitle('')).toBeNull();
  });
});

describe('copyTitle', () => {
  it('adds "copy" and stays within the limit', () => {
    expect(copyTitle('Park run')).toBe('Park run copy');
    const long = copyTitle('y'.repeat(MAX_TITLE_LENGTH));
    expect(long.endsWith(' copy')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
  });
});

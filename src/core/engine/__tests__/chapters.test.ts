import {
  addMarker,
  chapterList,
  chapterStamp,
  fitMarkers,
  moveMarker,
  removeMarker,
  renameMarker,
} from '../chapters';

describe('markers', () => {
  it('adds in time order, never two at the same point', () => {
    let m = addMarker([], 30.04, 'b', 'Setup');
    m = addMarker(m, 5, 'a', 'Hello');
    m = addMarker(m, 30.2, 'c', 'Again');
    expect(m.map(x => [x.id, x.sec])).toEqual([
      ['a', 5],
      ['b', 30],
    ]);
  });

  it('renames, moves, removes and fits', () => {
    let m = addMarker([], 5, 'a', 'Hello');
    m = addMarker(m, 50, 'b', 'Two');
    m = renameMarker(m, 'a', 'Hi');
    m = moveMarker(m, 'b', 2);
    expect(m.map(x => [x.id, x.name, x.sec])).toEqual([
      ['b', 'Two', 2],
      ['a', 'Hi', 5],
    ]);
    expect(removeMarker(m, 'a')).toHaveLength(1);
    expect(fitMarkers(m, 4)).toHaveLength(1);
  });
});

describe('chapterStamp', () => {
  it('writes minutes or hours', () => {
    expect(chapterStamp(0, false)).toBe('0:00');
    expect(chapterStamp(245.9, false)).toBe('4:05');
    expect(chapterStamp(3723, true)).toBe('1:02:03');
    expect(chapterStamp(65, true)).toBe('0:01:05');
  });
});

describe('chapterList', () => {
  it('starts at 0:00 with an intro when the first marker is later', () => {
    const m = [
      { id: 'a', sec: 60, name: 'Setup' },
      { id: 'b', sec: 200, name: 'Result' },
    ];
    const list = chapterList(m, 600, 'Intro');
    expect(list.text).toBe('0:00 Intro\n1:00 Setup\n3:20 Result');
    expect(list.problems).toEqual([]);
  });

  it('uses a marker at the start as the first chapter', () => {
    const m = [
      { id: 'a', sec: 0.4, name: 'Hello' },
      { id: 'b', sec: 30, name: '' },
    ];
    const list = chapterList(m, 40, 'Intro');
    expect(list.text).toBe('0:00 Hello\n0:30 Intro');
    expect(list.problems).toEqual(['tooFew']);
  });

  it('flags chapters under ten seconds', () => {
    const m = [
      { id: 'a', sec: 15, name: 'A' },
      { id: 'b', sec: 20, name: 'B' },
    ];
    expect(chapterList(m, 100, 'Intro').problems).toEqual(['tooShort']);
  });
});

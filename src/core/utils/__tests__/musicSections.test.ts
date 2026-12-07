import type { Track } from '../../types/music';
import { musicSections } from '../musicSections';

const track = (id: string, mood?: Track['mood']): Track => ({
  id,
  title: id,
  bpm: 120,
  beats: [],
  downbeats: [],
  durationSec: 60,
  audioUri: `asset:///music/${id}.m4a`,
  mood,
});

describe('musicSections', () => {
  it('groups by mood in display order, keeping order inside groups', () => {
    const sections = musicSections([
      track('a', 'chill'),
      track('b', 'upbeat'),
      track('c', 'chill'),
      track('d', 'upbeat'),
    ]);
    expect(sections.map(s => s.mood)).toEqual(['upbeat', 'chill']);
    expect(sections[0].data.map(t => t.id)).toEqual(['b', 'd']);
    expect(sections[1].data.map(t => t.id)).toEqual(['a', 'c']);
  });

  it('puts tracks without a mood last and drops empty groups', () => {
    const sections = musicSections([track('x'), track('y', 'chill')]);
    expect(sections).toHaveLength(1);
    expect(sections[0].data.map(t => t.id)).toEqual(['x', 'y']);
  });
});

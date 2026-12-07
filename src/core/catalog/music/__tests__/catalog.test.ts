import { CATALOG } from '../catalog';
import { DEFAULT_TRACK_ID, getTrack, TRACKS } from '../tracks';
import { TEST_TRACK } from '../testTrack';

describe('music catalog', () => {
  it.each(CATALOG.map(t => [t.id, t] as const))(
    '%s is a usable track',
    (_, track) => {
      expect(track.audioUri).toBe(`asset:///music/${track.id}.m4a`);
      expect(track.bpm).toBeGreaterThanOrEqual(60);
      expect(track.bpm).toBeLessThanOrEqual(200);
      expect(track.beats.length).toBeGreaterThan(32);
      for (let i = 1; i < track.beats.length; i++) {
        expect(track.beats[i]).toBeGreaterThan(track.beats[i - 1]);
      }
      const beatSet = new Set(track.beats);
      expect(track.downbeats.every(d => beatSet.has(d))).toBe(true);
      expect(track.beats[track.beats.length - 1]).toBeLessThanOrEqual(
        track.durationSec,
      );
      // Long enough for the longest edit (60 s) after the first downbeat.
      expect(track.durationSec - track.downbeats[0]).toBeGreaterThanOrEqual(60);

      expect(track.credit).toBeDefined();
      expect(track.credit?.artist).not.toBe('');
    },
  );

  it('has unique ids', () => {
    expect(new Set(CATALOG.map(t => t.id)).size).toBe(CATALOG.length);
  });

  it('resolves the default, unknown ids and the old test track', () => {
    expect(TRACKS.some(t => t.id === DEFAULT_TRACK_ID)).toBe(true);
    expect(getTrack('no-such-track').id).toBe(DEFAULT_TRACK_ID);
    expect(getTrack(TEST_TRACK.id)).toBe(TEST_TRACK);
    expect(TRACKS).not.toContain(TEST_TRACK);
  });
});

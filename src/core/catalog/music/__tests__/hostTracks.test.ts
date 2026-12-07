import type { Track } from '../../../types/music';
import { beatsAreSure } from '../../../types/music';
import {
  DEFAULT_TRACK_ID,
  getTrack,
  registerTrack,
  unregisterTrack,
} from '../tracks';

const hostTrack = (over: Partial<Track> = {}): Track => ({
  id: 'host-audio:abc',
  title: 'Mine',
  bpm: 100,
  beats: [0.6, 1.2, 1.8],
  downbeats: [0.6],
  durationSec: 90,
  audioUri: 'host:audio%3Aabc',
  source: 'host',
  ...over,
});

describe('host tracks', () => {
  it('are found while registered, then fall back to the default', () => {
    const track = hostTrack();
    registerTrack(track);
    expect(getTrack(track.id)).toBe(track);
    unregisterTrack(track.id);
    expect(getTrack(track.id).id).toBe(DEFAULT_TRACK_ID);
  });

  it('need a host-audio: id, so they never shadow a bundled track', () => {
    expect(() => registerTrack(hostTrack({ id: DEFAULT_TRACK_ID }))).toThrow(
      'host-audio:',
    );
    expect(getTrack(DEFAULT_TRACK_ID).source).toBeUndefined();
  });
});

describe('beatsAreSure', () => {
  it('bundled tracks are sure; host songs only above the threshold', () => {
    expect(beatsAreSure(getTrack(DEFAULT_TRACK_ID))).toBe(true);
    expect(beatsAreSure(hostTrack({ confidence: 0.8 }))).toBe(true);
    expect(beatsAreSure(hostTrack({ confidence: 0.1 }))).toBe(false);
    expect(beatsAreSure(hostTrack({ confidence: 1, beats: [] }))).toBe(false);
  });
});

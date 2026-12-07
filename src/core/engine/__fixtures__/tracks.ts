import type { Track } from '../../types/music';

/** A steady test track: [bpm] in 4/4, first beat at [offsetSec]. */
export function makeTrack(bpm = 120, durationSec = 120, offsetSec = 0): Track {
  const beatSec = 60 / bpm;
  const beats: number[] = [];
  for (let t = offsetSec; t < durationSec; t += beatSec) {
    beats.push(Math.round(t * 1000) / 1000);
  }
  return {
    id: `test-${bpm}`,
    title: `Test ${bpm} BPM`,
    bpm,
    beats,
    downbeats: beats.filter((_, i) => i % 4 === 0),
    durationSec,
    audioUri: 'asset:///music/test.m4a',
  };
}

import type { Track } from '../../types/music';

/**
 * Steady 120 BPM, 4/4 placeholder used until licensed tracks are bundled
 * (Phase 3). Audio: android/app/src/main/assets/music/test-120.m4a — a
 * synthesized kick/hat/pad loop, 90 s, kick on every beat from 0 s.
 */
function makeGrid(bpm: number, durationSec: number): number[] {
  const beatSec = 60 / bpm;
  const beats: number[] = [];
  for (let t = 0; t < durationSec; t += beatSec) {
    beats.push(Math.round(t * 1000) / 1000);
  }
  return beats;
}

const DURATION_SEC = 90;
const beats = makeGrid(120, DURATION_SEC);

export const TEST_TRACK: Track = {
  id: 'test-120',
  title: 'Test click 120',
  bpm: 120,
  beats,
  downbeats: beats.filter((_, i) => i % 4 === 0),
  durationSec: DURATION_SEC,
  audioUri: 'asset:///music/test-120.m4a',
};

import type { Timeline } from 'stellar-core/types/timeline';
import type { WebPlayer } from 'stellar-media-web';
import { editLengthSec } from 'stellar-core/engine/edit';

/**
 * Stands in for stellar-media-web's player (jsdom has no workers or
 * OffscreenCanvas): keeps a position, records what it was asked to do.
 */
export type FakePlayers = {
  /** Makes a player (Services.makePlayer). */
  make: () => WebPlayer;
  /** What the players were asked, in order: 'load', 'play', 'seek 1.00'… */
  calls: string[];
  /** Every edit loaded. */
  loaded: Timeline[];
};

export function fakePlayerFactory(): FakePlayers {
  const calls: string[] = [];
  const loaded: Timeline[] = [];
  const make = (): WebPlayer => {
    let position = 0;
    let duration = 0;
    let playing = false;
    const times = new Set<(sec: number) => void>();
    return {
      get playing() {
        return playing;
      },
      async load(timeline, atSec = 0) {
        calls.push('load');
        loaded.push(timeline);
        playing = false;
        duration = editLengthSec(timeline.clips);
        position = Math.min(Math.max(0, atSec), duration);
        return { durationSec: duration };
      },
      async play() {
        calls.push('play');
        playing = true;
      },
      async pause() {
        calls.push('pause');
        playing = false;
        return position;
      },
      async seek(sec) {
        calls.push(`seek ${sec.toFixed(2)}`);
        position = sec;
        for (const l of times) l(sec);
      },
      position: () => position,
      currentTime: () => position,
      onTime: l => {
        times.add(l);
        return () => times.delete(l);
      },
      onEnded: () => () => undefined,
      stats: () => null,
      destroy: () => calls.push('destroy'),
    };
  };
  return { make, calls, loaded };
}

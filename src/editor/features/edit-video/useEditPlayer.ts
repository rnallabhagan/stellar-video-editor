import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { Timeline } from 'stellar-core/types/timeline';
import { errorCodeOf, type WebPlayer } from 'stellar-media-web';

export type PlayerStatus = 'idle' | 'loading' | 'ready' | 'failed';

/** The live player as Edit video uses it. */
export type EditPlayer = {
  status: PlayerStatus;
  /** Why it failed (an E_ code), when it did. */
  errorCode: string | null;
  playing: boolean;
  /** Edit seconds; while playing, a few times a second (see `now`). */
  position: number;
  durationSec: number;
  /** The position this moment (every display frame while playing). */
  now: () => number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** Shows the frame at [sec]; scrubbing calls it often, the latest wins. */
  seek: (sec: number) => void;
  /** A drag starts (true) or ends (false): playback waits for it. */
  hold: (on: boolean) => void;
};

type Options = {
  /** Where the player's canvas goes. */
  host: RefObject<HTMLElement | null>;
  /** The edit as native plays it (`forNative`), or null while there's none. */
  timeline: Timeline | null;
  /** Makes the player on a canvas (the composition root's). */
  makePlayer: (canvas: HTMLCanvasElement) => WebPlayer;
  /**
   * Start playing once the first edit is shown (if the page may make sound).
   * Read when that first load ends, so a late change (the phone layout is
   * measured after the first paint) neither reloads the edit nor is missed.
   */
  autoplay: boolean;
  /**
   * Where the playhead goes when the edit changes (before's clips, after's,
   * the playhead's edit second); without it, the same edit second.
   */
  follow?: (
    before: Timeline['clips'],
    after: Timeline['clips'],
    at: number,
  ) => number;
};

/** The browser lets a page make sound once someone has clicked or typed on it. */
const mayMakeSound = (): boolean =>
  (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
    .userActivation?.hasBeenActive ?? true;

/**
 * The web player (stellar-media-web: decoding and drawing in a worker,
 * sound here) for the edit being worked on. A changed edit is reloaded
 * where the playhead was, playing on if it was. Calls run one at a time,
 * so a seek never lands in the middle of a reload.
 */
export function useEditPlayer({
  host,
  timeline,
  makePlayer,
  autoplay,
  follow,
}: Options): EditPlayer {
  const playerRef = useRef<WebPlayer | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const loads = useRef(0);
  const shownOnce = useRef(false);
  const autoplayRef = useRef(autoplay);
  const followRef = useRef(follow);
  useLayoutEffect(() => {
    autoplayRef.current = autoplay;
    followRef.current = follow;
  });
  /** The edit the player has (for `follow`). */
  const shown = useRef<Timeline | null>(null);
  const seekTarget = useRef<number | null>(null);
  const seeking = useRef(false);
  /** Playing as asked for (a play may still be waiting in the queue). */
  const wantsPlay = useRef(false);
  /** Paused for a seek or a drag; plays on when it ends. */
  const resumeAfter = useRef(false);
  /** A drag is holding playback paused (`hold`). */
  const held = useRef(false);
  const positionRef = useRef(0);
  const [status, setStatus] = useState<PlayerStatus>('idle');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [durationSec, setDurationSec] = useState(0);

  /** Runs [job] after the jobs before it; a failed one doesn't block the rest. */
  const run = useCallback((job: (p: WebPlayer) => Promise<void>): void => {
    queue.current = queue.current.then(async () => {
      const player = playerRef.current;
      if (!player) return;
      try {
        await job(player);
      } catch (error) {
        if (errorCodeOf(error) === 'E_CANCELLED') return;
        setErrorCode(errorCodeOf(error));
        setStatus('failed');
      }
    });
  }, []);

  // One canvas and player per mount: a canvas hands its drawing to a
  // worker only once, so React's dev double mount needs a fresh one.
  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const canvas = document.createElement('canvas');
    parent.appendChild(canvas);
    let player: WebPlayer;
    try {
      player = makePlayer(canvas);
    } catch (error) {
      // No workers or OffscreenCanvas: this browser can't play edits.
      canvas.remove();
      const code = errorCodeOf(error) ?? 'E_UNSUPPORTED_CODEC';
      void Promise.resolve().then(() => {
        setErrorCode(code);
        setStatus('failed');
      });
      return;
    }
    playerRef.current = player;
    // Dev builds: the player for measuring playback (stats) from a test.
    if (import.meta.env.DEV) {
      (globalThis as { __stellarPlayer?: unknown }).__stellarPlayer = player;
    }
    const offTime = player.onTime(sec => {
      // A scrub owns the position: the pause it makes reports the old
      // playing time, which pulled the playhead back for a frame.
      if (seeking.current || held.current) return;
      positionRef.current = sec;
      setPosition(sec);
    });
    const offEnd = player.onEnded(() => {
      wantsPlay.current = false;
      setPlaying(false);
    });
    return () => {
      offTime();
      offEnd();
      playerRef.current = null;
      player.destroy();
      canvas.remove();
    };
  }, [host, makePlayer]);

  useEffect(() => {
    if (!timeline) return;
    const mine = ++loads.current;
    if (!shownOnce.current) setStatus('loading');
    run(async player => {
      if (mine !== loads.current) return; // a newer edit is on its way
      const wasPlaying = player.playing;
      const was = shown.current;
      const at =
        was && followRef.current
          ? followRef.current(was.clips, timeline.clips, player.position())
          : player.position();
      shown.current = timeline;
      // A reload shows the new edit where the playhead was, straight away
      // (seeking to it afterwards drew the first clip in between).
      const { durationSec: length } = await player.load(timeline, at);
      setDurationSec(length);
      const to = Math.min(at, length);
      positionRef.current = to;
      setPosition(to);
      setErrorCode(null);
      setStatus('ready');
      const first = !shownOnce.current;
      shownOnce.current = true;
      if (wasPlaying || (first && autoplayRef.current && mayMakeSound())) {
        wantsPlay.current = true;
        await player.play();
      } else {
        wantsPlay.current = false;
      }
      setPlaying(player.playing);
    });
  }, [timeline, run]);

  const play = useCallback((): void => {
    wantsPlay.current = true;
    run(async player => {
      await player.play();
      setPlaying(player.playing);
    });
  }, [run]);

  const pause = useCallback((): void => {
    wantsPlay.current = false;
    resumeAfter.current = false;
    run(async player => {
      const at = await player.pause();
      positionRef.current = at;
      setPosition(at);
      setPlaying(false);
    });
  }, [run]);

  const toggle = useCallback((): void => {
    if (resumeAfter.current) {
      // Paused by a scrub: Pause means stay paused.
      resumeAfter.current = false;
      setPlaying(false);
    } else if (wantsPlay.current) pause();
    else play();
  }, [play, pause]);

  /** Plays again once the seeks are done (and no drag holds it). */
  const resumeOnce = useCallback((): void => {
    if (!resumeAfter.current || held.current || seeking.current) return;
    resumeAfter.current = false;
    play();
  }, [play]);

  // Scrubbing: one seek at a time, always to the newest position asked for.
  // A seek while playing pauses once and plays again after the last seek:
  // seeking a playing player paused, re-seeked and restarted the sound on
  // every pointer move, so the picture and playhead shook during a drag.
  const seek = useCallback(
    (sec: number): void => {
      seekTarget.current = sec;
      positionRef.current = sec;
      setPosition(sec);
      if (wantsPlay.current) {
        wantsPlay.current = false;
        resumeAfter.current = true;
        run(async player => {
          await player.pause();
        });
      }
      if (seeking.current) return;
      seeking.current = true;
      const next = (): void => {
        run(async player => {
          const target = seekTarget.current;
          seekTarget.current = null;
          if (target !== null) {
            await player.seek(target);
            if (!resumeAfter.current) setPlaying(player.playing);
          }
        });
        void queue.current.then(() => {
          if (seekTarget.current !== null) next();
          else {
            seeking.current = false;
            resumeOnce();
          }
        });
      };
      next();
    },
    [run, resumeOnce],
  );

  /** A drag holds playback paused until it lets go (then plays on if it was). */
  const hold = useCallback(
    (on: boolean): void => {
      held.current = on;
      if (on && wantsPlay.current) {
        wantsPlay.current = false;
        resumeAfter.current = true;
        run(async player => {
          await player.pause();
        });
      }
      if (!on) resumeOnce();
    },
    [run, resumeOnce],
  );

  const now = useCallback(
    (): number =>
      resumeAfter.current
        ? positionRef.current
        : playerRef.current?.currentTime() ?? positionRef.current,
    [],
  );

  return {
    status,
    errorCode,
    playing,
    position,
    durationSec,
    now,
    play,
    pause,
    toggle,
    seek,
    hold,
  };
}

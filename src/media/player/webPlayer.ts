import { outputSize } from 'stellar-core/engine/frame';
import type { Timeline } from 'stellar-core/types/timeline';
import { MediaError } from '../errors';
import type { MediaBlob } from '../probe/probe';
import { audioPlan } from '../render/audioPlan';
import { editPlan } from '../render/plan';
import { toWorker, type WorkerMedia } from '../remote/remoteMedia';
import { startModuleWorker } from '../workers/workerUrls';
import type { PlayerRequest, PlayerResponse } from '../workers/playerProtocol';
import { createAudioOut, type AudioOut, type ClockPoint } from './audioOut';
import type { PlaybackStats } from './playback';

/** Preview quality: the short side of the output, as the phone's live player (720p). */
export const PREVIEW_SHORT_SIDE = 720;
/** How often the picture gets a fresh reading of the sound's clock, and time is reported. */
const CLOCK_EVERY_MS = 250;

/** The live player the editor shows (the phone's `StellarPlayer`). */
export type WebPlayer = {
  /**
   * Shows this edit (as stellar-core `forNative` makes it), paused at
   * [atSec] (0 by default, kept within its length). Resolves with its
   * length once that frame is drawn. A reload passes where the playhead
   * was, so the first clip never flashes up in between.
   */
  load: (
    timeline: Timeline,
    atSec?: number,
  ) => Promise<{ durationSec: number }>;
  /**
   * Plays from where it is (from the start again once at the end). Call it
   * from a click: browsers only start sound after one.
   */
  play: () => Promise<void>;
  /** Pauses on the exact frame; resolves with the position. */
  pause: () => Promise<number>;
  /** Shows the frame at edit second [sec] (frame-exact), playing on if it was. */
  seek: (sec: number) => Promise<void>;
  readonly playing: boolean;
  /** The position, edit seconds (while playing: as of the last time update). */
  position: () => number;
  /**
   * The position this moment: while playing, read from the sound's clock
   * (for a playhead that moves every display frame); paused, the position.
   */
  currentTime: () => number;
  /** Position while playing, a few times a second. Returns unsubscribe. */
  onTime: (listener: (sec: number) => void) => () => void;
  /** Played to the end. Returns unsubscribe. */
  onEnded: (listener: () => void) => () => void;
  /** The last playback's numbers (frames drawn, late frames, trace). */
  stats: () => PlaybackStats | null;
  /** Closes the worker, its decoders and the sound. */
  destroy: () => void;
};

/** The worker side, as the page sees it. */
export type PlayerWorker = {
  postMessage(message: PlayerRequest, transfer?: Transferable[]): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<PlayerResponse>) => void,
  ): void;
  terminate(): void;
};

export type WebPlayerOptions = {
  /** Where the edit is drawn (its control moves to the worker). */
  canvas: HTMLCanvasElement;
  /** The file behind a uri: clips (the media library) and the music (bundled). */
  resolveFile: (uri: string) => Promise<MediaBlob>;
  /** Record when each frame is shown (checking A/V sync). */
  trace?: boolean;
  /** The player worker's script (`workerUrlsAt`). */
  workerUrl?: string;
  /** Tests pass their own. */
  makeWorker?: () => PlayerWorker;
  makeAudio?: () => AudioOut;
};

/** A request without its id (per message type: Omit on a union would merge them). */
type Unnumbered<T> = T extends unknown ? Omit<T, 'id'> : never;
type NumberedRequest = Extract<PlayerRequest, { id: number }>;

const absNow = (): number => performance.timeOrigin + performance.now();

/** Where the edit is at this moment by a clock reading. */
const editAt = (clock: ClockPoint): number =>
  clock.editSec + (absNow() - clock.atAbsMs) / 1000;

/**
 * The web's live player: decoding and drawing happen in a worker on an
 * OffscreenCanvas; the sound plays here (Web Audio) and leads: the worker
 * draws the frame due by the sound's clock.
 */
export function createWebPlayer({
  canvas,
  resolveFile,
  trace = false,
  workerUrl,
  makeWorker = () => {
    if (!workerUrl) throw new Error('The player needs its worker’s URL.');
    return startModuleWorker(workerUrl);
  },
  makeAudio = createAudioOut,
}: WebPlayerOptions): WebPlayer {
  const worker = makeWorker();
  const audio = makeAudio();
  const offscreen = canvas.transferControlToOffscreen();
  worker.postMessage({ type: 'init', canvas: offscreen }, [offscreen]);

  let nextId = 1;
  const waiting = new Map<
    number,
    { resolve: (r: PlayerResponse) => void; reject: (e: MediaError) => void }
  >();
  const timeListeners = new Set<(sec: number) => void>();
  const endListeners = new Set<() => void>();
  let durationSec = 0;
  let position = 0;
  let playing = false;
  /** Where the current play started (the clock reads earlier until the sound starts). */
  let playFrom = 0;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let lastStats: PlaybackStats | null = null;

  const stopTicker = (): void => {
    if (ticker !== null) clearInterval(ticker);
    ticker = null;
  };

  const finish = (stats: PlaybackStats): void => {
    if (!playing) return;
    playing = false;
    stopTicker();
    audio.stop();
    position = durationSec;
    lastStats = stats;
    for (const l of timeListeners) l(position);
    for (const l of endListeners) l();
  };

  worker.addEventListener('message', ({ data }) => {
    if (data.type === 'ended') {
      finish(data.stats);
      return;
    }
    const job = waiting.get(data.id);
    if (!job) return;
    waiting.delete(data.id);
    if (data.type === 'error')
      job.reject(new MediaError(data.code, data.message));
    else job.resolve(data);
  });

  const ask = (
    request: Unnumbered<NumberedRequest>,
    transfer: Transferable[] = [],
  ): Promise<PlayerResponse> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ ...request, id } as NumberedRequest, transfer);
    });

  /** The files the worker has, by uri: sent once, kept while in the edit. */
  const sent = new Map<string, { file: MediaBlob; release: () => void }>();

  const pause = async (): Promise<number> => {
    if (!playing) return position;
    playing = false;
    stopTicker();
    const clock = audio.clock();
    audio.stop();
    const reply = await ask({ type: 'pause' });
    if (reply.type === 'paused') lastStats = reply.stats;
    const at = clock
      ? editAt(clock)
      : reply.type === 'paused'
      ? reply.sec
      : position;
    position = Math.min(Math.max(0, at), durationSec);
    // Paused on the exact frame for the position (the playing frame can lag a little).
    await ask({ type: 'seek', sec: position });
    for (const l of timeListeners) l(position);
    return position;
  };

  const play = async (): Promise<void> => {
    if (playing || durationSec <= 0) return;
    if (position >= durationSec - 0.01) position = 0;
    playing = true;
    playFrom = position;
    // Sound first, inside the click.
    const start = audio.play(position);
    try {
      await ask({ type: 'play', fromSec: position, clock: start, trace });
    } catch (error) {
      playing = false;
      audio.stop();
      throw error;
    }
    stopTicker();
    ticker = setInterval(() => {
      const clock = audio.clock();
      if (!playing || !clock) return;
      worker.postMessage({ type: 'clock', clock });
      position = Math.min(Math.max(position, editAt(clock)), durationSec);
      for (const l of timeListeners) l(position);
    }, CLOCK_EVERY_MS);
  };

  return {
    get playing() {
      return playing;
    },

    async load(timeline, atSec = 0) {
      if (playing) await pause();
      const uris = [
        ...new Set([
          ...timeline.clips.map(c => c.uri),
          ...(timeline.music && !timeline.music.off
            ? [timeline.music.uri]
            : []),
        ]),
      ];
      const files = Object.fromEntries(
        await Promise.all(
          uris.map(async uri => [uri, await resolveFile(uri)] as const),
        ),
      );
      const { width, height } = outputSize(timeline.aspect, PREVIEW_SHORT_SIDE);
      audio.load(audioPlan(timeline, editPlan(timeline)), files);
      const fresh: Record<string, WorkerMedia> = {};
      const keep: string[] = [];
      const transfer: Transferable[] = [];
      const dropped: (() => void)[] = [];
      for (const [uri, file] of Object.entries(files)) {
        const before = sent.get(uri);
        if (before?.file === file) {
          keep.push(uri);
          continue;
        }
        if (before) dropped.push(before.release);
        const out = toWorker(file);
        fresh[uri] = out.value;
        transfer.push(...out.transfer);
        sent.set(uri, { file, release: out.release });
      }
      for (const [uri, before] of sent) {
        if (!(uri in files)) {
          dropped.push(before.release);
          sent.delete(uri);
        }
      }
      const reply = await ask(
        { type: 'load', timeline, files: fresh, keep, width, height },
        transfer,
      );
      dropped.forEach(release => release());
      if (reply.type !== 'loaded') throw new Error('Player: unexpected reply');
      durationSec = reply.durationSec;
      position = Math.min(Math.max(0, atSec), durationSec);
      await ask({ type: 'seek', sec: position });
      return { durationSec };
    },

    play,
    pause,

    async seek(sec) {
      const resume = playing;
      if (resume) await pause();
      position = Math.min(Math.max(0, sec), durationSec);
      await ask({ type: 'seek', sec: position });
      for (const l of timeListeners) l(position);
      if (resume) await play();
    },

    position: () => position,

    currentTime() {
      const clock = playing ? audio.clock() : null;
      if (!clock) return position;
      return Math.min(Math.max(playFrom, editAt(clock)), durationSec);
    },

    onTime(listener) {
      timeListeners.add(listener);
      return () => timeListeners.delete(listener);
    },

    onEnded(listener) {
      endListeners.add(listener);
      return () => endListeners.delete(listener);
    },

    stats: () => lastStats,

    destroy() {
      playing = false;
      stopTicker();
      audio.dispose();
      worker.terminate();
      for (const { release } of sent.values()) release();
      sent.clear();
      for (const job of waiting.values()) {
        job.reject(new MediaError('E_CANCELLED', 'The player was closed.'));
      }
      waiting.clear();
    },
  };
}

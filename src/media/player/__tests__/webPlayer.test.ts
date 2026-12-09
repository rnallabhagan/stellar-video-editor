import type { Timeline } from 'stellar-core/types/timeline';
import { errorCodeOf } from '../../errors';
import type {
  PlayerRequest,
  PlayerResponse,
} from '../../workers/playerProtocol';
import type { AudioOut, ClockPoint } from '../audioOut';
import type { PlaybackStats } from '../playback';
import { createWebPlayer, type PlayerWorker } from '../webPlayer';

/** A worker that answers like player.worker.ts (or fails when told to). */
function fakeWorker(answer: (r: PlayerRequest) => PlayerResponse | null) {
  const sent: { message: PlayerRequest; transfer?: Transferable[] }[] = [];
  let listener: ((e: MessageEvent<PlayerResponse>) => void) | null = null;
  const worker: PlayerWorker = {
    postMessage: (message, transfer) => {
      sent.push({ message, transfer });
      const reply = answer(message);
      if (reply)
        queueMicrotask(() =>
          listener?.({ data: reply } as MessageEvent<PlayerResponse>),
        );
    },
    addEventListener: (_type, l) => {
      listener = l;
    },
    terminate: vi.fn(),
  };
  return { worker, sent };
}

const STATS: PlaybackStats = {
  drawn: 10,
  late: 0,
  trace: [],
  lateAt: [],
};

const ok = (r: PlayerRequest): PlayerResponse | null => {
  switch (r.type) {
    case 'load':
      return { type: 'loaded', id: r.id, durationSec: 3 };
    case 'seek':
      return { type: 'shown', id: r.id, sec: r.sec, skipped: false };
    case 'play':
      return { type: 'playing', id: r.id };
    case 'pause':
      return { type: 'paused', id: r.id, sec: 1, stats: STATS };
    default:
      return null;
  }
};

/** The sound, standing in for Web Audio (Node has none): a clock we set. */
function fakeAudio() {
  let clock: ClockPoint | null = null;
  const calls: string[] = [];
  const audio: AudioOut = {
    master: null,
    load: () => calls.push('load'),
    play: from => {
      calls.push(`play ${from}`);
      clock = {
        editSec: from,
        atAbsMs: performance.timeOrigin + performance.now(),
      };
      return clock;
    },
    stop: () => {
      calls.push('stop');
      clock = null;
    },
    clock: () => clock,
    dispose: () => calls.push('dispose'),
  };
  return {
    audio,
    calls,
    setClock: (c: ClockPoint) => {
      clock = c;
    },
  };
}

/** jsdom has no OffscreenCanvas: a canvas that hands over a token. */
const OFFSCREEN = { offscreen: true } as unknown as OffscreenCanvas;
const canvas = {
  transferControlToOffscreen: () => OFFSCREEN,
} as unknown as HTMLCanvasElement;

const timeline = {
  aspect: '9:16',
  clips: [
    { id: 'a', uri: 'media:1', inSec: 0, outSec: 1 },
    { id: 'b', uri: 'media:2', inSec: 0, outSec: 1 },
    { id: 'c', uri: 'media:1', inSec: 2, outSec: 3 },
  ],
} as unknown as Timeline;

describe('createWebPlayer', () => {
  it('hands the canvas to the worker, then the edit with its files at 720p', async () => {
    const { worker, sent } = fakeWorker(ok);
    const files: Record<string, Blob> = {
      'media:1': new Blob(['1']),
      'media:2': new Blob(['2']),
    };
    const player = createWebPlayer({
      canvas,
      resolveFile: async uri => files[uri],
      makeWorker: () => worker,
      makeAudio: () => fakeAudio().audio,
    });
    expect(sent[0]).toEqual({
      message: { type: 'init', canvas: OFFSCREEN },
      transfer: [OFFSCREEN],
    });
    expect(await player.load(timeline)).toEqual({ durationSec: 3 });
    const load = sent[1].message;
    expect(load).toMatchObject({ type: 'load', width: 720, height: 1280 });
    if (load.type !== 'load') throw new Error('expected load');
    expect(Object.keys(load.files)).toEqual(['media:1', 'media:2']); // each file once
    // Loading shows the first frame.
    expect(sent[2].message).toMatchObject({ type: 'seek', sec: 0 });
    await player.seek(1.25);
    expect(sent[3].message).toMatchObject({ type: 'seek', sec: 1.25 });
  });

  it('a reload shows the edit where the playhead was, never its start in between', async () => {
    const { worker, sent } = fakeWorker(ok);
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['1']),
      makeWorker: () => worker,
      makeAudio: () => fakeAudio().audio,
    });
    await player.load(timeline);
    sent.length = 0;
    await player.load(timeline, 2);
    const seeks = sent
      .map(s => s.message)
      .filter(m => m.type === 'seek')
      .map(m => (m.type === 'seek' ? m.sec : null));
    expect(seeks).toEqual([2]);
    expect(player.position()).toBe(2);
    // Past the end of a shorter edit: its last moment.
    await player.load(timeline, 99);
    expect(player.position()).toBe(3);
  });

  it('a worker error rejects with its code', async () => {
    const { worker } = fakeWorker(r =>
      r.type === 'load'
        ? {
            type: 'error',
            id: r.id,
            code: 'E_UNSUPPORTED_CODEC',
            message: 'nope',
          }
        : null,
    );
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['x']),
      makeWorker: () => worker,
      makeAudio: () => fakeAudio().audio,
    });
    const error = await player.load(timeline).catch((e: unknown) => e);
    expect(errorCodeOf(error)).toBe('E_UNSUPPORTED_CODEC');
  });

  it('destroy closes the worker; pending calls end as cancelled', async () => {
    const { worker } = fakeWorker(() => null); // never answers
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['x']),
      makeWorker: () => worker,
      makeAudio: () => fakeAudio().audio,
    });
    const seek = player.seek(1).catch((e: unknown) => e);
    player.destroy();
    expect(worker.terminate).toHaveBeenCalled();
    expect(errorCodeOf(await seek)).toBe('E_CANCELLED');
  });

  it('plays: the sound starts first, the worker follows its clock', async () => {
    const { worker, sent } = fakeWorker(ok);
    const sound = fakeAudio();
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['x']),
      makeWorker: () => worker,
      makeAudio: () => sound.audio,
    });
    await player.load(timeline);
    await player.seek(0.5);
    await player.play();
    expect(player.playing).toBe(true);
    expect(sound.calls).toContain('play 0.5');
    const play = sent.find(x => x.message.type === 'play')?.message;
    expect(play).toMatchObject({ type: 'play', fromSec: 0.5 });
    await player.play(); // already playing: nothing new
    expect(sent.filter(x => x.message.type === 'play')).toHaveLength(1);
    player.destroy();
  });

  it('pauses on the exact frame where the sound got to', async () => {
    const { worker, sent } = fakeWorker(ok);
    const sound = fakeAudio();
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['x']),
      makeWorker: () => worker,
      makeAudio: () => sound.audio,
    });
    await player.load(timeline);
    await player.play();
    // The sound is 1.25 s in, as of now.
    sound.setClock({
      editSec: 1.25,
      atAbsMs: performance.timeOrigin + performance.now(),
    });
    // The playhead reads the clock directly, never before where play began.
    expect(player.currentTime()).toBeGreaterThanOrEqual(1.25);
    sound.setClock({
      editSec: -0.2,
      atAbsMs: performance.timeOrigin + performance.now(),
    });
    expect(player.currentTime()).toBe(0);
    sound.setClock({
      editSec: 1.25,
      atAbsMs: performance.timeOrigin + performance.now(),
    });
    const at = await player.pause();
    expect(at).toBeGreaterThanOrEqual(1.25);
    expect(at).toBeLessThan(1.4);
    expect(sound.calls).toContain('stop');
    const last = sent[sent.length - 1].message;
    expect(last).toMatchObject({ type: 'seek' });
    expect(player.playing).toBe(false);
    expect(player.stats()).toEqual(STATS);
    expect(player.currentTime()).toBe(at);
    player.destroy();
  });

  it('at the end: stops, reports the end, plays from the start next time', async () => {
    const hook: { post?: (e: MessageEvent<PlayerResponse>) => void } = {};
    const { worker, sent } = fakeWorker(ok);
    const listen = worker.addEventListener;
    worker.addEventListener = (type, l) => {
      hook.post = l;
      listen(type, l);
    };
    const sound = fakeAudio();
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['x']),
      makeWorker: () => worker,
      makeAudio: () => sound.audio,
    });
    await player.load(timeline);
    const ended = vi.fn();
    player.onEnded(ended);
    await player.play();
    hook.post?.({
      data: { type: 'ended', id: 0, stats: STATS },
    } as MessageEvent<PlayerResponse>);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(player.playing).toBe(false);
    expect(player.position()).toBe(3);
    await player.play();
    expect(
      sent.filter(x => x.message.type === 'play').map(x => x.message),
    ).toEqual([
      expect.objectContaining({ fromSec: 0 }),
      expect.objectContaining({ fromSec: 0 }),
    ]);
    player.destroy();
  });

  it('a worker that can’t play leaves it paused, sound off', async () => {
    const { worker } = fakeWorker(r =>
      r.type === 'play'
        ? { type: 'error', id: r.id, code: 'E_RENDER', message: 'no' }
        : ok(r),
    );
    const sound = fakeAudio();
    const player = createWebPlayer({
      canvas,
      resolveFile: async () => new Blob(['x']),
      makeWorker: () => worker,
      makeAudio: () => sound.audio,
    });
    await player.load(timeline);
    await expect(player.play()).rejects.toThrow('no');
    expect(player.playing).toBe(false);
    expect(sound.calls[sound.calls.length - 1]).toBe('stop');
  });
});

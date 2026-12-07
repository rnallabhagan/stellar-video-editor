import type { AnalyzeProgress, ClipSignals } from 'stellar-core/types/media';
import { DEFAULT_ANALYZE_OPTIONS } from 'stellar-core/types/media';
import { createWebMediaEngine, errorCodeOf, WEB_ANALYZER_VERSION } from '../..';
import type { AnalyzeRequest, AnalyzeResponse } from '../../workers/protocol';
import {
  createWorkerAnalyzer,
  type ClipAnalyzer,
  type WorkerLike,
} from '../analyzer';

const SIGNALS = { uri: 'media:1', analyzerVersion: 7 } as ClipSignals;
const FILE = new File(['x'], 'a.mp4');

describe('engine analysis', () => {
  it('analyses through the analyzer with the phone’s default options', async () => {
    const calls: unknown[] = [];
    const analyzer: ClipAnalyzer = {
      analyze: async (uri, file, options, onProgress) => {
        calls.push([uri, file, options]);
        onProgress({ uri, progress: 0.5, stage: 'frames' });
        return SIGNALS;
      },
      analyzeSong: () => Promise.reject(new Error('not used')),
      cancel: vi.fn(),
    };
    const media = createWebMediaEngine({
      resolveFile: async () => FILE,
      analyzer,
    });
    const heard: AnalyzeProgress[] = [];
    const stop = media.onAnalyzeProgress(e => heard.push(e));
    expect(await media.analyzeClip('media:1', { sampleFps: 4 })).toBe(SIGNALS);
    expect(calls).toEqual([
      ['media:1', FILE, { ...DEFAULT_ANALYZE_OPTIONS, sampleFps: 4 }],
    ]);
    expect(heard).toEqual([{ uri: 'media:1', progress: 0.5, stage: 'frames' }]);
    stop();
    await media.analyzeClip('media:1');
    expect(heard).toHaveLength(1); // unsubscribed
    media.cancelAnalysis();
    expect(analyzer.cancel).toHaveBeenCalled();
    expect(media.getAnalyzerVersion()).toBe(WEB_ANALYZER_VERSION);
  });
});

/** A fake worker that answers like analyze.worker.ts. */
function fakeWorker() {
  const sent: AnalyzeRequest[] = [];
  let listener: ((e: MessageEvent<AnalyzeResponse>) => void) | null = null;
  const worker: WorkerLike = {
    postMessage: m => sent.push(m),
    addEventListener: (_type, l) => {
      listener = l;
    },
  };
  const reply = (data: AnalyzeResponse): void =>
    listener?.({ data } as MessageEvent<AnalyzeResponse>);
  return { worker, sent, reply };
}

describe('worker analyzer', () => {
  it('routes progress and results by id', async () => {
    const { worker, sent, reply } = fakeWorker();
    const make = vi.fn(() => worker);
    const analyzer = createWorkerAnalyzer(make);
    const progress1: AnalyzeProgress[] = [];
    const first = analyzer.analyze(
      'media:1',
      FILE,
      DEFAULT_ANALYZE_OPTIONS,
      e => progress1.push(e),
    );
    const second = analyzer.analyze(
      'media:2',
      FILE,
      DEFAULT_ANALYZE_OPTIONS,
      () => undefined,
    );
    expect(make).toHaveBeenCalledTimes(1); // one worker for every clip
    expect(sent.map(m => [m.type, m.id])).toEqual([
      ['analyze', 1],
      ['analyze', 2],
    ]);
    reply({
      type: 'progress',
      id: 1,
      event: { uri: 'media:1', progress: 0.3, stage: 'audio' },
    });
    reply({ type: 'result', id: 2, signals: { ...SIGNALS, uri: 'media:2' } });
    reply({ type: 'result', id: 1, signals: SIGNALS });
    expect((await first).uri).toBe('media:1');
    expect((await second).uri).toBe('media:2');
    expect(progress1).toHaveLength(1);
  });

  it('keeps the contract error code and cancels running clips', async () => {
    const { worker, sent, reply } = fakeWorker();
    const analyzer = createWorkerAnalyzer(() => worker);
    const job = analyzer.analyze(
      'media:1',
      FILE,
      DEFAULT_ANALYZE_OPTIONS,
      () => undefined,
    );
    analyzer.cancel();
    expect(sent.at(-1)).toEqual({ type: 'cancel', id: 1 });
    reply({
      type: 'error',
      id: 1,
      code: 'E_CANCELLED',
      message: 'Analysis cancelled',
    });
    const error = await job.catch((e: unknown) => e);
    expect(errorCodeOf(error)).toBe('E_CANCELLED');
  });

  it('analyses songs in the same worker, with hints and progress', async () => {
    const { worker, sent, reply } = fakeWorker();
    const analyzer = createWorkerAnalyzer(() => worker);
    const fractions: number[] = [];
    const hints = { beats: [0, 0.5, 1] };
    const song = analyzer.analyzeSong(FILE, { hints, maxSec: 600 }, f =>
      fractions.push(f),
    );
    const clip = analyzer.analyze(
      'media:1',
      FILE,
      DEFAULT_ANALYZE_OPTIONS,
      () => undefined,
    );
    expect(sent[0]).toMatchObject({ type: 'song', id: 1, hints, maxSec: 600 });
    reply({ type: 'song-progress', id: 1, fraction: 0.5 });
    const analysis = {
      bpm: 120,
      beats: [0.5],
      downbeats: [0.5],
      durationSec: 30,
      confidence: 0.9,
      loudness: [0.2],
      analyzerVersion: 1,
      fromHints: false,
    };
    reply({ type: 'song', id: 1, analysis });
    reply({ type: 'result', id: 2, signals: SIGNALS });
    expect(await song).toEqual(analysis);
    expect(fractions).toEqual([0.5]);
    expect((await clip).uri).toBe('media:1');
  });

  it('a song that can’t be read rejects with its code', async () => {
    const { worker, reply } = fakeWorker();
    const analyzer = createWorkerAnalyzer(() => worker);
    const song = analyzer.analyzeSong(FILE, {});
    reply({ type: 'error', id: 1, code: 'E_DECODE', message: 'no sound' });
    expect(errorCodeOf(await song.catch((e: unknown) => e))).toBe('E_DECODE');
  });
});

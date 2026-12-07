import { getTrack } from 'stellar-core/catalog/music/tracks';
import {
  MediaError,
  type MediaBlob,
  type SongAnalysis,
  type SongFacts,
  type SongOptions,
} from 'stellar-media-web';
import { describe, expect, it, vi } from 'vitest';
import { isEditorError, type EditorError } from '../../../errors';
import { createHostMusic, type HostMusicOptions } from '../hostMusic';
import { createHostMediaLibrary } from '../mediaLibrary';

const song = (id: string, bytes = 10): File =>
  new File([new Uint8Array(bytes)], `${id}.mp3`, { type: 'audio/mpeg' });

const ANALYSIS: SongAnalysis = {
  bpm: 120,
  beats: [0.5, 1, 1.5, 2],
  downbeats: [0.5],
  durationSec: 180,
  confidence: 0.9,
  loudness: [0.1, 0.2],
  analyzerVersion: 1,
  fromHints: false,
};

function setup(over: Partial<HostMusicOptions> = {}) {
  const library = createHostMediaLibrary();
  const analyze = vi.fn<
    (uri: string, options: SongOptions) => Promise<SongAnalysis>
  >(() => Promise.resolve(ANALYSIS));
  const facts = vi.fn<(file: MediaBlob) => Promise<SongFacts>>(file =>
    Promise.resolve({ durationSec: 180, sizeBytes: file.size }),
  );
  const reported: EditorError[] = [];
  let used: string[] = [];
  const music = createHostMusic({
    library,
    facts,
    analyze,
    inUse: () => used,
    report: e => reported.push(e),
    ...over,
  });
  return {
    music,
    library,
    analyze,
    facts,
    reported,
    use: (ids: string[]) => {
      used = ids;
    },
  };
}

async function rejection(promise: Promise<unknown>): Promise<EditorError> {
  const error = await promise.catch((e: unknown) => e);
  if (!isEditorError(error)) throw new Error(`not an EditorError: ${error}`);
  return error;
}

describe('host music', () => {
  it('analyses a song and offers it as a track getTrack finds', async () => {
    const { music, library, analyze } = setup();
    const track = await music.add({
      file: song('a'),
      id: 'song-1',
      title: 'Sunrise',
      artist: 'Band',
    });
    expect(track).toMatchObject({
      title: 'Sunrise',
      artist: 'Band',
      source: 'host',
      inputId: 'song-1',
      bpm: 120,
      beats: ANALYSIS.beats,
      confidence: 0.9,
    });
    expect(track.id.startsWith('host-audio:')).toBe(true);
    expect(getTrack(track.id)).toBe(track);
    expect(await library.resolve(track.audioUri)).toBeInstanceOf(File);
    expect(analyze).toHaveBeenCalledWith(
      track.audioUri,
      { hints: undefined },
      undefined,
    );
    expect(music.store.getState().tracks).toEqual([track]);
    music.clear();
  });

  it('the same host id again is the same track, analysed once', async () => {
    const { music, analyze } = setup();
    const [a, b] = await Promise.all([
      music.add({ file: song('a'), id: 's', title: 'A' }),
      music.add({ file: song('a2'), id: 's', title: 'A' }),
    ]);
    const c = await music.add({ file: song('a3'), id: 's', title: 'A' });
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(analyze).toHaveBeenCalledTimes(1);
    music.clear();
  });

  it('refuses a song over the size or length limit before decoding it', async () => {
    const limits = { maxAudioDurationSec: 600, maxAudioSizeBytes: 100 };
    const { music, analyze, facts } = setup({ limits });
    const big = await rejection(
      music.add({ file: song('big', 101), id: 'big', title: 'Big' }),
    );
    expect(big).toMatchObject({ code: 'E_FILE_TOO_LARGE', inputId: 'big' });
    expect(facts).not.toHaveBeenCalled();

    facts.mockResolvedValueOnce({ durationSec: 601, sizeBytes: 10 });
    const long = await rejection(
      music.add({ file: song('long'), id: 'long', title: 'Long' }),
    );
    expect(long.code).toBe('E_FILE_TOO_LARGE');
    expect(long.message).toContain('longer than 10 minutes');
    expect(analyze).not.toHaveBeenCalled();
    music.clear();
  });

  it('a song that can’t be decoded is reported with its id and let go', async () => {
    const { music, library, facts } = setup();
    facts.mockRejectedValueOnce(
      new MediaError('E_UNSUPPORTED_CODEC', 'no decoder'),
    );
    const error = await rejection(
      music.add({ file: song('x'), id: 'x', title: 'Odd' }),
    );
    expect(error).toMatchObject({ code: 'E_UNSUPPORTED_CODEC', inputId: 'x' });
    expect(error.message).toContain('“Odd”');
    expect(music.store.getState().tracks).toEqual([]);
    await expect(library.resolve('host:audio%3Ax')).rejects.toThrow();
  });

  it('keeps at most maxTracks, never letting go of one the edit uses', async () => {
    const { music, use } = setup({ maxTracks: 3 });
    const first = await music.add({ file: song('1'), id: '1', title: '1' });
    use([first.id]);
    for (const id of ['2', '3', '4', '5']) {
      await music.add({ file: song(id), id, title: id });
    }
    const kept = music.store.getState().tracks.map(t => t.inputId);
    expect(kept).toEqual(['5', '4', '1']);
    expect(getTrack(first.id)).toBe(first);
    // A let-go song is no longer a track (getTrack falls back).
    expect(getTrack('host-audio:audio%3A2').source).not.toBe('host');
    music.clear();
  });

  it('reports hints it couldn’t use and keeps the beats it found', async () => {
    const { music, analyze, reported } = setup();
    analyze.mockResolvedValueOnce({
      ...ANALYSIS,
      hintProblem: 'only 3 beats; 8 are needed',
    });
    const hints = { beats: [0, 1, 2] };
    await music.add({ file: song('h'), id: 'h', title: 'Hinted', hints });
    expect(analyze.mock.calls[0][1]).toEqual({ hints });
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({
      code: 'E_INVALID_INPUT',
      inputId: 'h',
    });
    music.clear();
  });

  it('a cancelled add leaves nothing behind', async () => {
    const { music, analyze } = setup();
    const stop = new AbortController();
    let finish: (a: SongAnalysis) => void = () => undefined;
    analyze.mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const adding = music.add(
      { file: song('c'), id: 'c', title: 'C' },
      { signal: stop.signal },
    );
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    stop.abort();
    finish(ANALYSIS);
    expect((await rejection(adding)).code).toBe('E_CANCELLED');
    expect(music.store.getState().tracks).toEqual([]);
  });

  it('clear lets go of every song', async () => {
    const { music, library } = setup();
    const track = await music.add({ file: song('a'), id: 'a', title: 'A' });
    music.clear();
    expect(music.store.getState().tracks).toEqual([]);
    expect(getTrack(track.id).source).not.toBe('host');
    await expect(library.resolve(track.audioUri)).rejects.toThrow();
    expect(
      (await rejection(music.add({ file: song('b'), title: 'B' }))).code,
    ).toBe('E_CANCELLED');
  });

  it('starts at the loudest part, and Start at snaps to a downbeat', async () => {
    const { music, analyze } = setup();
    const beats = Array.from({ length: 360 }, (_, i) => i * 0.5);
    analyze.mockResolvedValueOnce({
      ...ANALYSIS,
      beats,
      downbeats: beats.filter((_, i) => i % 4 === 0),
      loudness: Array.from({ length: 180 }, (_, s) => (s >= 100 ? 0.9 : 0.1)),
    });
    const track = await music.add({ file: song('l'), id: 'l', title: 'L' });
    expect(track.startSec).toBe(100);
    expect(music.setStart(track.id, 31.3)?.startSec).toBe(32);
    expect(getTrack(track.id).startSec).toBe(32);
    expect(music.store.getState().tracks[0].startSec).toBe(32);
    // Never so late that less than 5 s are left.
    expect(music.setStart(track.id, 500)?.startSec).toBe(174);
    expect(music.setStart('host-audio:nope', 3)).toBeNull();
    music.clear();
  });
});

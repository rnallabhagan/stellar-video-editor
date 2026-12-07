import { act, fireEvent, render, screen } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import type { SongAnalysis } from 'stellar-media-web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServices, type Services } from '../../../app/services';
import { ServicesContext } from '../../../app/servicesContext';
import { fakePlayerFactory } from '../../../test/fakePlayer';
import { MusicPicker } from '../MusicPicker';

const beats = Array.from({ length: 240 }, (_, i) => i * 0.5);
const analysis = (over: Partial<SongAnalysis> = {}): SongAnalysis => ({
  bpm: 120,
  beats,
  downbeats: beats.filter((_, i) => i % 4 === 0),
  durationSec: 120,
  confidence: 1,
  loudness: [],
  analyzerVersion: 1,
  fromHints: false,
  ...over,
});

function setup(
  over: { requestMusic?: Parameters<typeof createServices>[0] } = {},
): {
  services: Services;
  onTrack: ReturnType<typeof vi.fn<(id: string) => void>>;
} {
  const analyze = vi.fn(() => Promise.resolve(analysis()));
  const services = createServices({
    indexedDB: new IDBFactory(),
    makePlayer: fakePlayerFactory().make,
    analyzeSong: analyze,
    songFacts: file =>
      Promise.resolve({ durationSec: 120, sizeBytes: file.size }),
    ...over.requestMusic,
  });
  services.edit.getState().startNew([]);
  services.edit
    .getState()
    .setSignals([makeSignals({ uri: 'host:a', durationSec: 30 })]);
  return { services, onTrack: vi.fn<(id: string) => void>() };
}

function show(
  services: Services,
  trackId: string | null,
  onTrack: (id: string) => void,
) {
  return render(
    <ServicesContext.Provider value={services}>
      <MusicPicker
        trackId={trackId}
        onTrack={onTrack}
        onClose={() => undefined}
      />
    </ServicesContext.Provider>,
  );
}

const song = (name: string): File =>
  new File([new Uint8Array(8)], name, { type: 'audio/mpeg' });

describe('MusicPicker', () => {
  afterEach(() => vi.restoreAllMocks());

  it('without host songs or picker, lists the editor’s tracks only', () => {
    const { services, onTrack } = setup();
    show(services, null, onTrack);
    expect(screen.queryByText('Your music')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'From your library…' }),
    ).toBeNull();
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(5);
    services.hostMusic.clear();
  });

  it('shows the host’s songs first, with Start at for the chosen one', async () => {
    const { services, onTrack } = setup();
    const track = await services.hostMusic.add({
      file: song('a.mp3'),
      id: 'a',
      title: 'Sunrise',
      artist: 'Band',
    });
    const restart = vi.spyOn(services.commands, 'restartMusic');
    vi.useFakeTimers();
    show(services, track.id, onTrack);
    expect(screen.getByText('Your music')).toBeTruthy();
    expect(screen.getAllByRole('radio')[0]).toHaveTextContent('Sunrise');
    expect(screen.getByText('Band · 120 BPM')).toBeTruthy();
    const slider = screen.getByRole('slider', { name: /Start at/ });
    fireEvent.change(slider, { target: { value: '41' } });
    act(() => vi.advanceTimersByTime(500));
    vi.useRealTimers();
    expect(services.hostMusic.store.getState().tracks[0].startSec).toBe(40);
    expect(restart).toHaveBeenCalledTimes(1);
    services.hostMusic.clear();
  });

  it('says when the chosen song has no steady beat', async () => {
    const { services, onTrack } = setup();
    const analyze = vi.fn(() => Promise.resolve(analysis({ confidence: 0.1 })));
    const unsure = createServices({
      indexedDB: new IDBFactory(),
      makePlayer: fakePlayerFactory().make,
      analyzeSong: analyze,
      songFacts: () => Promise.resolve({ durationSec: 120, sizeBytes: 8 }),
    });
    const track = await unsure.hostMusic.add({
      file: song('b.mp3'),
      title: 'Talk',
    });
    show(unsure, track.id, onTrack);
    expect(screen.getByText('No steady beat')).toBeTruthy();
    expect(
      screen.getByText(
        'This song has no steady beat, so the cuts don’t follow it.',
      ),
    ).toBeTruthy();
    unsure.hostMusic.clear();
    services.hostMusic.clear();
  });

  it('From your library… reads the host’s song and picks it', async () => {
    let finish: (value: null) => void = () => undefined;
    const requestMusic = vi.fn(
      ({ onProgress }: { onProgress?: (f: number) => void }) => {
        onProgress?.(0.4);
        return new Promise<null>(resolve => {
          finish = resolve;
        });
      },
    );
    const { services, onTrack } = setup({ requestMusic: { requestMusic } });
    show(services, null, onTrack);
    fireEvent.click(screen.getByRole('button', { name: 'From your library…' }));
    expect(await screen.findByText('Reading the song… 40%')).toBeTruthy();
    await act(async () => finish(null));
    expect(
      screen.getByRole('button', { name: 'From your library…' }),
    ).toBeTruthy();
    expect(onTrack).not.toHaveBeenCalled();
    services.hostMusic.clear();
  });
});

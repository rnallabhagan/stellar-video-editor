import { render, screen, waitFor } from '@testing-library/react';
import { RemoteMedia, type MediaBlob } from 'stellar-media-web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Services } from '../../../app/services';
import { ServicesContext } from '../../../app/servicesContext';
import { testServices } from '../../../test/fixtures';
import { TrimStage } from '../TrimStage';

const remote = (playableUrl: string | null): RemoteMedia =>
  new RemoteMedia(
    { size: 10, read: () => Promise.resolve(new Uint8Array(0)) },
    'beach.mp4',
    0,
    playableUrl,
  );

function stageWith(file: MediaBlob): {
  stage: HTMLElement;
  getThumbnail: ReturnType<typeof vi.fn>;
} {
  const base = testServices();
  const getThumbnail = vi.fn((_uri: string, sec: number) =>
    Promise.resolve(`data:image/png;base64,still-at-${sec}`),
  );
  const services: Services = {
    ...base,
    resolveMediaFile: () => Promise.resolve(file),
    media: { ...base.media, getThumbnail },
  };
  render(
    <ServicesContext.Provider value={services}>
      <TrimStage
        uri="host:a"
        aspect="9:16"
        fill
        focus={undefined}
        span={{ inSec: 2, outSec: 5 }}
        scrubSec={null}
        playing={false}
        startSec={null}
      />
    </ServicesContext.Provider>,
  );
  return { stage: screen.getByRole('img'), getThumbnail };
}

describe('TrimStage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('plays a local file from an object URL', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const { stage } = stageWith(new File(['x'], 'a.mp4'));
    await waitFor(() =>
      expect(stage.querySelector('video')?.getAttribute('src')).toBe(
        'blob:local',
      ),
    );
  });

  it('plays a remote video from its URL when no headers are needed', async () => {
    const { stage, getThumbnail } = stageWith(
      remote('https://cdn.example/beach.mp4'),
    );
    await waitFor(() =>
      expect(stage.querySelector('video')?.getAttribute('src')).toBe(
        'https://cdn.example/beach.mp4',
      ),
    );
    expect(getThumbnail).not.toHaveBeenCalled();
  });

  it('shows still frames for a remote video the browser can’t play itself', async () => {
    const { stage, getThumbnail } = stageWith(remote(null));
    await waitFor(() =>
      expect(stage.querySelector('img')?.getAttribute('src')).toBe(
        'data:image/png;base64,still-at-2',
      ),
    );
    expect(stage.querySelector('video')).toBeNull();
    expect(getThumbnail).toHaveBeenCalledWith('host:a', 2, 640);
  });
});

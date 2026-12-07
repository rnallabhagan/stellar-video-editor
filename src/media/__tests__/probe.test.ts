import { readFileSync } from 'node:fs';
import { MediaError, createWebMediaEngine, errorCodeOf, probeBlob } from '..';

/** A real test video as a browser File. */
function fixture(name: string, lastModified = 1_700_000_000_000): File {
  const bytes = readFileSync(
    new URL(`../__fixtures__/${name}`, import.meta.url),
  );
  return new File([bytes], name, { lastModified });
}

describe('probe (Mediabunny, container only)', () => {
  it('reads an H.264 MP4: length, size, rate, date, file facts', async () => {
    const file = fixture('h264-320x240-30fps.mp4');
    const info = await probeBlob(file);
    expect(info.durationSec).toBeCloseTo(1.5, 1);
    expect(info).toMatchObject({
      width: 320,
      height: 240,
      rotation: 0,
      frameRate: 30,
      sizeBytes: file.size,
      lastModifiedMs: 1_700_000_000_000,
      displayName: 'h264-320x240-30fps.mp4',
      createdAtMs: Date.UTC(2026, 10, 2, 10, 15, 0),
    });
  });

  it('reports rotation clockwise with the stored size, like the phone', async () => {
    // ffmpeg -display_rotation 90 turns it 90° counter-clockwise = 270° clockwise.
    const info = await probeBlob(fixture('rotated-90.mp4'));
    expect(info).toMatchObject({ width: 320, height: 240, rotation: 270 });
  });

  it('reads WebM and MOV too', async () => {
    const webm = await probeBlob(fixture('vp9-25fps.webm'));
    expect(webm).toMatchObject({ width: 320, height: 240, frameRate: 25 });
    expect(webm.durationSec).toBeCloseTo(1, 1);
    const mov = await probeBlob(fixture('h264.mov'));
    expect(mov).toMatchObject({ width: 320, height: 240, frameRate: 30 });
  });

  it('rejects a file that isn’t a video with the contract code', async () => {
    const error = await probeBlob(fixture('not-a-video.mp4')).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MediaError);
    expect(errorCodeOf(error)).toBe('E_UNSUPPORTED_CODEC');
  });
});

describe('web MediaEngine', () => {
  it('probes by uri through the app’s file lookup', async () => {
    const files = new Map([['media:1', fixture('h264.mov')]]);
    const media = createWebMediaEngine({
      resolveFile: async uri => {
        const file = files.get(uri);
        if (!file) throw new MediaError('E_URI_ACCESS', 'gone');
        return file;
      },
    });
    expect((await media.probe('media:1')).displayName).toBe('h264.mov');
    await expect(media.probe('media:2')).rejects.toMatchObject({
      code: 'E_URI_ACCESS',
    });
  });

  it('says clearly what isn’t built yet', async () => {
    const media = createWebMediaEngine({
      resolveFile: () => Promise.reject(new Error('unused')),
    });
    await expect(media.renderPreview({} as never)).rejects.toThrow(
      'renderPreview isn’t available in the browser yet.',
    );
  });
});

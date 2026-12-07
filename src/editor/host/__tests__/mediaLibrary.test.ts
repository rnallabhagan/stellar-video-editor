import { errorCodeOf } from 'stellar-media-web';
import { HOST_URI_PREFIX, createHostMediaLibrary } from '../mediaLibrary';

const ids = (): (() => string) => {
  let n = 0;
  return () => `id${++n}`;
};

describe('host media library', () => {
  it('gives each video a host: uri and resolves it to the same bytes', async () => {
    const library = createHostMediaLibrary({ newId: ids() });
    const file = new File(['abc'], 'beach.mp4', { type: 'video/mp4' });
    const uri = await library.add({ file });
    expect(uri).toBe(`${HOST_URI_PREFIX}id1`);
    expect(await library.resolve(uri)).toBe(file);
    expect(await library.nameOf(uri)).toBe('beach.mp4');
  });

  it('keeps the uri when the same file is added again', async () => {
    const library = createHostMediaLibrary({ newId: ids() });
    const file = new File(['abc'], 'beach.mp4');
    expect(await library.add({ file })).toBe(await library.add({ file }));
  });

  it('names a bare Blob, keeping its type and bytes', async () => {
    const library = createHostMediaLibrary({ newId: ids() });
    const blob = new Blob(['abcd'], { type: 'video/webm' });
    const named = await library.resolve(
      await library.add({ file: blob, name: 'party.webm' }),
    );
    if (!(named instanceof File)) throw new Error('expected a File');
    expect(named.name).toBe('party.webm');
    expect(named.type).toBe('video/webm');
    expect(named.size).toBe(4);
    const unnamed = await library.resolve(
      await library.add({ file: new Blob(['x']) }),
    );
    expect(unnamed.name).toBe('Video 2');
  });

  it('rejects unknown uris with E_URI_ACCESS and no uri in the message', async () => {
    const library = createHostMediaLibrary();
    const error = await library
      .resolve('host:missing-secret-token')
      .catch((e: unknown) => e);
    expect(errorCodeOf(error)).toBe('E_URI_ACCESS');
    expect(String((error as Error).message)).not.toContain('secret');
    expect(await library.nameOf('media:other')).toBeNull();
  });

  it('reports only known uris as readable, and forgets everything on clear', async () => {
    const library = createHostMediaLibrary({ newId: ids() });
    const uri = await library.add({ file: new File(['a'], 'a.mp4') });
    expect(await library.requestAccess([uri, 'host:nope'])).toEqual([uri]);
    library.clear();
    expect(await library.requestAccess([uri])).toEqual([]);
  });

  it('forgets one video on remove, and takes the same file again later', async () => {
    const library = createHostMediaLibrary({ newId: ids() });
    const file = new File(['a'], 'a.mp4');
    const uri = await library.add({ file });
    library.remove(uri);
    await expect(library.resolve(uri)).rejects.toMatchObject({
      code: 'E_URI_ACCESS',
    });
    expect(await library.nameOf(uri)).toBeNull();
    const again = await library.add({ file });
    expect(await library.resolve(again)).toBe(file);
  });
});

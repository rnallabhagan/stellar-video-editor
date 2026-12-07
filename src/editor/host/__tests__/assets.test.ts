import { errorCodeOf } from 'stellar-media-web';
import { bundledUrl, createBundledFetcher, isBundled } from '../assets';

describe('bundled assets', () => {
  it('maps music uris under the host’s assets URL', () => {
    expect(bundledUrl('asset:///music/pop-city.m4a', '/stellar/')).toBe(
      '/stellar/music/pop-city.m4a',
    );
    expect(bundledUrl('asset:///music/pop-city.m4a', '/stellar')).toBe(
      '/stellar/music/pop-city.m4a',
    );
    expect(
      bundledUrl('asset:///music/a.m4a', 'https://cdn.example.com/x/'),
    ).toBe('https://cdn.example.com/x/music/a.m4a');
  });

  it('refuses anything that isn’t a plain track file name', () => {
    for (const uri of [
      'asset:///music/../secrets.m4a',
      'asset:///music/sub/track.m4a',
      'asset:///music/track.mp3',
      'asset:///music/track.m4a?x=1',
      'asset:///music/.hidden.m4a',
      'host:abc',
    ]) {
      expect(bundledUrl(uri, '/stellar/')).toBeNull();
    }
    expect(isBundled('asset:///music/a.m4a')).toBe(true);
    expect(isBundled('host:abc')).toBe(false);
  });

  it('fetches a track, and fails with E_URI_ACCESS on HTTP errors', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('ok.m4a')
        ? new Response('music', { headers: { 'Content-Type': 'audio/mp4' } })
        : new Response(null, { status: 404 }),
    );
    const fetchBundled = createBundledFetcher('/stellar/', fetchFn);
    expect((await fetchBundled('asset:///music/ok.m4a')).size).toBe(5);
    expect(fetchFn).toHaveBeenCalledWith('/stellar/music/ok.m4a');
    const error = await fetchBundled('asset:///music/missing.m4a').catch(
      (e: unknown) => e,
    );
    expect(errorCodeOf(error)).toBe('E_URI_ACCESS');
  });

  it('refuses a web page served in place of a track (assets not copied)', async () => {
    const fetchBundled = createBundledFetcher(
      '/stellar/',
      async () =>
        new Response('<!doctype html>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    );
    const error = await fetchBundled('asset:///music/a.m4a').catch(
      (e: unknown) => e,
    );
    expect(errorCodeOf(error)).toBe('E_URI_ACCESS');
    expect(String(error)).toContain('/stellar/music/a.m4a is a web page');
  });
});

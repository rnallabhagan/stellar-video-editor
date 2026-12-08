import { errorCodeOf } from 'stellar-media-web';
import {
  arrived,
  bundledUrl,
  createBundledFetcher,
  isBundled,
} from '../assets';

/** What an app web view's own scheme answers: status 0, no headers. */
function appSchemeResponse(body: string): Response {
  return {
    ok: false,
    status: 0,
    type: 'basic',
    headers: new Headers(),
    body: null,
    blob: async () => new Blob([body]),
  } as unknown as Response;
}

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

  it('takes a status-0 answer from an app web view’s own scheme (Capacitor)', async () => {
    const fetchBundled = createBundledFetcher(
      'capacitor://localhost/stellar/',
      async () => appSchemeResponse('music'),
    );
    expect((await fetchBundled('asset:///music/a.m4a')).size).toBe(5);
  });

  it('never takes status 0 over http(s), or an opaque answer', () => {
    const zero = appSchemeResponse('');
    expect(arrived(zero, 'https://cdn.example.com/music/a.m4a')).toBe(false);
    expect(arrived(zero, 'http://localhost/music/a.m4a')).toBe(false);
    expect(arrived(zero, 'capacitor://localhost/stellar/music/a.m4a')).toBe(
      true,
    );
    expect(arrived(zero, 'file:///app/stellar/music/a.m4a')).toBe(true);
    const opaque = { ...zero, type: 'opaque' } as Response;
    expect(arrived(opaque, 'capacitor://localhost/stellar/music/a.m4a')).toBe(
      false,
    );
    expect(
      arrived(new Response(null, { status: 404 }), 'capacitor://x/a.m4a'),
    ).toBe(false);
  });
});

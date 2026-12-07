import { MediaError } from 'stellar-media-web';

/** Bundled music is addressed as on the phone: `asset:///music/<file>.m4a`. */
const MUSIC_PREFIX = 'asset:///music/';

/** Track file names: no paths, no queries, only .m4a. */
const TRACK_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.m4a$/;

/** True for `asset:///` uris (files that ship with the editor, not the host's videos). */
export function isBundled(uri: string): boolean {
  return uri.startsWith('asset:///');
}

/** The URL of a bundled file under [assetsUrl], or null if it isn't one. */
export function bundledUrl(uri: string, assetsUrl: string): string | null {
  if (!uri.startsWith(MUSIC_PREFIX)) return null;
  const file = uri.slice(MUSIC_PREFIX.length);
  if (!TRACK_FILE.test(file)) return null;
  const base = assetsUrl.endsWith('/') ? assetsUrl : `${assetsUrl}/`;
  return `${base}music/${file}`;
}

/** Fetches bundled files from the host's copy of the editor's assets. */
export function createBundledFetcher(
  assetsUrl: string,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): (uri: string) => Promise<Blob> {
  return async uri => {
    const url = bundledUrl(uri, assetsUrl);
    if (!url) throw new MediaError('E_URI_ACCESS', 'Not a bundled file.');
    const response = await fetchFn(url);
    if (!response.ok) {
      throw new MediaError(
        'E_URI_ACCESS',
        `Couldn’t load the music track ${url} (HTTP ${response.status}).`,
      );
    }
    // A server without the file often answers with the app's own page.
    const type = response.headers.get('Content-Type') ?? '';
    if (type.startsWith('text/')) {
      response.body?.cancel().catch(() => undefined);
      throw new MediaError(
        'E_URI_ACCESS',
        `${url} is a web page, not a music track: the editor’s assets aren’t served at assetsUrl.`,
      );
    }
    return response.blob();
  };
}

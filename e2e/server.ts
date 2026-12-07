/**
 * The e2e tests' servers. No COOP/COEP headers anywhere: the editor must
 * work on an ordinary page.
 *
 * App origin (APP_PORT): the fixture page, the package's dist/, its assets
 * at /stellar/ and the test videos at /videos/.
 * Other origin (CDN_PORT): the same videos and assets with CORS, as a
 * storage bucket or CDN serves them.
 *
 * /videos/<name> answers Range requests, and so does /songs/<name> (the
 * test songs). Query options:
 *   no-range   answers whole (a server without Range support)
 *   status=N   answers HTTP N
 *   slow=MS    waits MS before each answer
 *   token=1    needs `Authorization: Bearer <token>` from /token; each token
 *              works for TOKEN_USES requests, then gets 401
 * Every /videos/ request is logged; GET /__log reads the log, and
 * POST /__log/reset empties it.
 * /no-music/ serves the assets, but the app's page in place of the music.
 * POST /__export saves the exported video to e2e/.output/<name>.
 */
import {
  createReadStream,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_PORT = 4310;
export const CDN_PORT = 4311;
export const TOKEN_USES = 4;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIRS = {
  fixture: join(ROOT, 'e2e', 'fixtures', 'page'),
  videos: join(ROOT, 'e2e', 'fixtures', 'videos'),
  songs: join(ROOT, 'e2e', 'fixtures', 'music'),
  dist: join(ROOT, 'dist'),
  assets: join(ROOT, 'dist', 'assets'),
  output: join(ROOT, 'e2e', '.output'),
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

type LogEntry = {
  origin: 'app' | 'cdn';
  file: string;
  range: string | null;
  status: number;
  bytes: number;
  auth: string | null;
};
const log: LogEntry[] = [];
const tokens = new Map<string, number>();
let nextToken = 1;

/** A file under [dir] for a url path, or null (and nothing outside dir). */
function fileIn(dir: string, path: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const file = normalize(join(dir, decoded));
  if (!file.startsWith(dir + sep)) return null;
  try {
    return statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function sendFile(res: ServerResponse, file: string): void {
  res.setHeader(
    'Content-Type',
    TYPES[extname(file)] ?? 'application/octet-stream',
  );
  res.setHeader('Content-Length', String(statSync(file).size));
  createReadStream(file).pipe(res);
}

function notFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.end('not found');
}

const wait = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

async function serveVideo(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  origin: LogEntry['origin'],
): Promise<void> {
  const songs = url.pathname.startsWith('/songs/');
  const name = url.pathname.slice(songs ? '/songs/'.length : '/videos/'.length);
  const file = fileIn(songs ? DIRS.songs : DIRS.videos, name);
  const range = req.headers.range ?? null;
  const auth = req.headers.authorization ?? null;
  const entry: LogEntry = {
    origin,
    file: name,
    range,
    status: 0,
    bytes: 0,
    auth,
  };
  log.push(entry);
  const answer = (status: number): void => {
    entry.status = status;
    res.statusCode = status;
    res.end();
  };
  if (!file) return answer(404);
  const slow = Number(url.searchParams.get('slow') ?? 0);
  if (slow > 0) await wait(slow);
  const status = Number(url.searchParams.get('status') ?? 0);
  if (status) return answer(status);
  if (url.searchParams.get('token')) {
    const token = /^Bearer (.+)$/.exec(auth ?? '')?.[1];
    const left = token ? tokens.get(token) ?? 0 : 0;
    if (!token || left <= 0) return answer(401);
    tokens.set(token, left - 1);
  }

  const size = statSync(file).size;
  res.setHeader('Content-Type', TYPES[extname(file)] ?? 'video/mp4');
  res.setHeader('Last-Modified', statSync(file).mtime.toUTCString());
  const match = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
  if (!match || url.searchParams.has('no-range')) {
    entry.status = 200;
    entry.bytes = size;
    res.setHeader('Content-Length', String(size));
    createReadStream(file).pipe(res);
    return;
  }
  const start = Number(match[1]);
  const end = Math.min(match[2] ? Number(match[2]) : size - 1, size - 1);
  if (start >= size || end < start) {
    res.setHeader('Content-Range', `bytes */${size}`);
    return answer(416);
  }
  entry.status = 206;
  entry.bytes = end - start + 1;
  res.statusCode = 206;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.setHeader('Content-Length', String(end - start + 1));
  createReadStream(file, { start, end }).pipe(res);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    req.on('data', (part: Buffer) => parts.push(part));
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

async function app(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://localhost:${APP_PORT}`);
  const path = url.pathname;
  if (path === '/') return sendFile(res, join(DIRS.fixture, 'index.html'));
  if (path === '/__log') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(log));
    return;
  }
  if (path === '/__log/reset' && req.method === 'POST') {
    log.length = 0;
    res.end('ok');
    return;
  }
  if (path === '/__export' && req.method === 'POST') {
    const name = (url.searchParams.get('name') ?? 'export.mp4').replace(
      /[^\w.-]/g,
      '_',
    );
    mkdirSync(DIRS.output, { recursive: true });
    writeFileSync(join(DIRS.output, name), await readBody(req));
    res.end('ok');
    return;
  }
  if (path === '/token') {
    const token = `t${nextToken++}`;
    tokens.set(token, TOKEN_USES);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ token }));
    return;
  }
  if (path.startsWith('/videos/') || path.startsWith('/songs/')) {
    return serveVideo(req, res, url, 'app');
  }
  // Assets copied without the music: like many app servers, the missing
  // file is answered with the app's own page.
  if (path.startsWith('/no-music/')) {
    const rest = path.slice('/no-music/'.length);
    const file = rest.startsWith('music/') ? null : fileIn(DIRS.assets, rest);
    return sendFile(res, file ?? join(DIRS.fixture, 'index.html'));
  }
  const [dir, rest] = path.startsWith('/dist/')
    ? [DIRS.dist, path.slice('/dist/'.length)]
    : path.startsWith('/stellar/')
    ? [DIRS.assets, path.slice('/stellar/'.length)]
    : [DIRS.fixture, path.slice(1)];
  const file = fileIn(dir, rest);
  return file ? sendFile(res, file) : notFound(res);
}

async function cdn(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://localhost:${CDN_PORT}`);
  res.setHeader('Access-Control-Allow-Origin', `http://localhost:${APP_PORT}`);
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (
    url.pathname.startsWith('/videos/') ||
    url.pathname.startsWith('/songs/')
  ) {
    return serveVideo(req, res, url, 'cdn');
  }
  if (url.pathname.startsWith('/stellar/')) {
    const file = fileIn(DIRS.assets, url.pathname.slice('/stellar/'.length));
    return file ? sendFile(res, file) : notFound(res);
  }
  notFound(res);
}

const guard =
  (handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>) =>
  (req: IncomingMessage, res: ServerResponse): void => {
    handler(req, res).catch((error: unknown) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  };

// The fixture page needs the built package.
readFileSync(join(DIRS.dist, 'index.js'));
createServer(guard(app)).listen(APP_PORT, 'localhost');
createServer(guard(cdn)).listen(CDN_PORT, 'localhost');
console.log(
  `e2e servers: http://localhost:${APP_PORT} (app), http://localhost:${CDN_PORT} (other origin)`,
);

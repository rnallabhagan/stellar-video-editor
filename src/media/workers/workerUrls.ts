import analyzeWorker from './analyze.worker?worker&url';
import playerWorker from './player.worker?worker&url';

/** Where the editor's workers load from. */
export type WorkerUrls = { analyze: string; player: string };

/** The built worker's file name ("analyze.worker-1a2b3c.js"). */
const fileOf = (url: string): string =>
  url.slice(url.lastIndexOf('/') + 1).split('?')[0] ?? url;

/**
 * The workers under `<assetsUrl>workers/`, where the host copied the
 * package's assets, so they load the same way whatever bundler the host
 * uses. The file names carry the build's hash: a host that forgot to copy
 * a new version's assets gets a clear 404, not an old worker. Running
 * from source (Vite's dev server, tests), Vite serves them itself.
 */
export function workerUrlsAt(assetsUrl: string): WorkerUrls {
  if (!import.meta.env.PROD) {
    return { analyze: analyzeWorker, player: playerWorker };
  }
  const base = new URL(
    'workers/',
    new URL(
      assetsUrl.endsWith('/') ? assetsUrl : `${assetsUrl}/`,
      typeof location === 'undefined' ? undefined : location.href,
    ),
  ).href;
  return {
    analyze: base + fileOf(analyzeWorker),
    player: base + fileOf(playerWorker),
  };
}

/**
 * A module worker from [url]. Browsers only start a worker from the
 * page's own origin; for assets on another origin (a CDN), a tiny worker
 * made here imports the real one, which needs CORS on those files.
 */
export function startModuleWorker(url: string): Worker {
  const absolute = new URL(url, location.href);
  if (absolute.origin === location.origin) {
    return new Worker(absolute, { type: 'module' });
  }
  const shim = URL.createObjectURL(
    new Blob([`import ${JSON.stringify(absolute.href)};`], {
      type: 'text/javascript',
    }),
  );
  try {
    return new Worker(shim, { type: 'module' });
  } finally {
    // The worker has fetched its script once it starts; the URL can go.
    setTimeout(() => URL.revokeObjectURL(shim), 10_000);
  }
}

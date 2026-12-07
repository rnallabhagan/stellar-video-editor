import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';
import { aliases } from '../vite.aliases.ts';

const ASSETS_DIR = fileURLToPath(new URL('../public-assets', import.meta.url));
const ASSETS_URL = '/stellar/';

const TYPES: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.task': 'application/octet-stream',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
};

/** Serves public-assets/ at /stellar/, as a host would after copying the editor's assets. */
function serveEditorAssets(): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = req.url?.split('?')[0] ?? '';
    if (!url.startsWith(ASSETS_URL)) return next();
    const file = normalize(
      join(ASSETS_DIR, decodeURIComponent(url.slice(ASSETS_URL.length))),
    );
    if (!file.startsWith(ASSETS_DIR + sep)) return next();
    let size: number;
    try {
      const stat = statSync(file);
      if (!stat.isFile()) return next();
      size = stat.size;
    } catch {
      return next();
    }
    res.setHeader(
      'Content-Type',
      TYPES[extname(file)] ?? 'application/octet-stream',
    );
    res.setHeader('Content-Length', String(size));
    res.setHeader('Cache-Control', 'no-cache');
    createReadStream(file).pipe(res);
  };
  return {
    name: 'serve-editor-assets',
    configureServer: server => void server.middlewares.use(middleware),
    configurePreviewServer: server => void server.middlewares.use(middleware),
  };
}

// Deliberately no Cross-Origin-Opener-Policy / Embedder-Policy headers: the
// editor must work in a host page that isn't cross-origin isolated.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), serveEditorAssets()],
  resolve: { alias: aliases },
  server: { port: 5174, strictPort: true, host: true },
  preview: { port: 4174, strictPort: true, host: true },
  build: { target: 'es2023', outDir: 'dist', emptyOutDir: true },
  worker: { format: 'es' },
});

/// <reference types="vitest/config" />
import { cpSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import type { OutputAsset, OutputChunk } from 'rolldown';
import dts from 'vite-plugin-dts';
import { aliases, srcPath } from './vite.aliases.ts';

/** The placeholder in src/mount.tsx that the built CSS replaces. */
const CSS_PLACEHOLDER = /(["'`])\/\*__STELLAR_EDITOR_CSS__\*\/\1/;

/**
 * Moves the built CSS into the editor's JavaScript as a string: the editor
 * puts it in its own shadow root, so hosts import no stylesheet and the
 * page's styles never mix with the editor's.
 */
function inlineEditorCss(): Plugin {
  return {
    name: 'stellar-inline-editor-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const styles = Object.values(bundle).filter(
        (file): file is OutputAsset =>
          file.type === 'asset' && file.fileName.endsWith('.css'),
      );
      const css = styles.map(file => String(file.source)).join('\n');
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- how Rollup drops an output file
      for (const file of styles) delete bundle[file.fileName];
      const entry = Object.values(bundle).find(
        (file): file is OutputChunk =>
          file.type === 'chunk' && CSS_PLACEHOLDER.test(file.code),
      );
      if (!entry) {
        this.error('The editor CSS placeholder is missing from the bundle.');
      }
      entry.code = entry.code.replace(CSS_PLACEHOLDER, () =>
        JSON.stringify(css),
      );
    },
  };
}

/** `new URL("assets/workers/x.js", import.meta.url).href` in the built editor. */
const WORKER_URL =
  /new URL\((["'`])(assets\/workers\/[^"'`]+)\1,\s*import\.meta\.url\)\.href/g;

/**
 * Leaves only the workers' names in the built editor: it loads them from
 * the host's `assetsUrl`, so a host bundler mustn't also copy them in.
 */
function plainWorkerNames(): Plugin {
  return {
    name: 'stellar-plain-worker-names',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && !file.fileName.startsWith('assets/')) {
          file.code = file.code.replace(WORKER_URL, (_m, _q, name: string) =>
            JSON.stringify(name),
          );
        }
      }
    },
  };
}

/**
 * Puts the editor's files for the host to serve (fonts, music, face
 * model) into dist/assets, next to the workers: the asset copier copies
 * that one folder.
 */
function shipAssets(): Plugin {
  return {
    name: 'stellar-ship-assets',
    apply: 'build',
    closeBundle() {
      cpSync('public-assets', 'dist/assets', { recursive: true });
    },
  };
}

/**
 * The React wrapper's build: React is the host's, and the editor is the
 * package's own index.js (with its own bundled React).
 */
function wrapperExternals(): Plugin {
  return {
    name: 'stellar-wrapper-externals',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'stellar-video-editor-entry') {
        return { id: './index.js', external: true };
      }
      if (/^react(-dom)?(\/.*)?$/.test(id)) return { id, external: true };
      return null;
    },
  };
}

/**
 * The editor's build also builds the wrapper, only for its bundled types
 * (react.d.ts); the wrapper's own build then replaces react.js.
 */
const libEntry = (wrapper: boolean): Record<string, string> =>
  wrapper
    ? { react: srcPath('react.tsx') }
    : { index: srcPath('index.ts'), react: srcPath('react.tsx') };

const dtsOptions = {
  tsconfigPath: './tsconfig.app.json',
  exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/__tests__/**'],
  bundleTypes: true,
};

export default defineConfig(({ command, mode }) => {
  const wrapper = mode === 'react';
  return {
    // Workers and assets load relative to the package's own files.
    base: './',
    // The bundled React runs in production mode whatever the host builds.
    define:
      command === 'build' && !wrapper
        ? { 'process.env.NODE_ENV': JSON.stringify('production') }
        : {},
    plugins: wrapper
      ? [wrapperExternals(), react()]
      : [
          react(),
          inlineEditorCss(),
          plainWorkerNames(),
          shipAssets(),
          // One bundled .d.ts per public entry: hosts see the API, not internals.
          dts(dtsOptions),
        ],
    resolve: { alias: wrapper ? [] : aliases },
    build: {
      target: 'es2023',
      outDir: 'dist',
      // The wrapper builds second, next to the editor.
      emptyOutDir: !wrapper,
      // Source maps stay out of the published package.
      sourcemap: false,
      minify: true,
      lib: {
        entry: libEntry(wrapper),
        formats: ['es'],
        fileName: (_format, name) => `${name}.js`,
      },
      rolldownOptions: {
        output: { chunkFileNames: 'editor-[hash].js' },
      },
    },
    // Workers as ES modules (the analysis worker import()s MediaPipe's
    // loader), in their own folder: hosts serve them from `<assetsUrl>workers/`.
    worker: {
      format: 'es',
      rolldownOptions: {
        output: {
          entryFileNames: 'assets/workers/[name]-[hash].js',
          chunkFileNames: 'assets/workers/[name]-[hash].js',
        },
      },
    },
    test: {
      globals: true,
      projects: [
        {
          extends: true,
          test: {
            name: 'core',
            environment: 'node',
            include: [
              'src/*.test.ts',
              'src/core/**/*.test.ts',
              'src/media/**/*.test.ts',
            ],
          },
        },
        {
          extends: true,
          test: {
            name: 'editor',
            environment: 'jsdom',
            include: ['src/editor/**/*.test.{ts,tsx}', 'src/*.test.tsx'],
            setupFiles: ['./src/editor/test/setup.ts'],
          },
        },
      ],
    },
  };
});

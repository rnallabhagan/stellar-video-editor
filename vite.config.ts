/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import { aliases, srcPath } from './vite.aliases.ts';

export default defineConfig({
  plugins: [
    react(),
    // One bundled .d.ts per public entry: hosts see the API, not internals.
    dts({
      tsconfigPath: './tsconfig.app.json',
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/__tests__/**'],
      bundleTypes: true,
    }),
  ],
  resolve: { alias: aliases },
  build: {
    target: 'es2023',
    outDir: 'dist',
    emptyOutDir: true,
    // Source maps stay out of the published package.
    sourcemap: false,
    minify: true,
    lib: {
      entry: { index: srcPath('index.ts') },
      formats: ['es'],
      fileName: (_format, name) => `${name}.js`,
    },
  },
  // Workers as ES modules: the analysis worker import()s MediaPipe's loader.
  worker: { format: 'es' },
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
          include: ['src/editor/**/*.test.{ts,tsx}'],
          setupFiles: ['./src/editor/test/setup.ts'],
        },
      },
    ],
  },
});

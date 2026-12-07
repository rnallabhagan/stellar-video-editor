/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

const entry = (file: string): string =>
  fileURLToPath(new URL(`./src/${file}`, import.meta.url));

export default defineConfig({
  plugins: [
    // One bundled .d.ts per public entry: hosts see the API, not internals.
    dts({
      tsconfigPath: './tsconfig.app.json',
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/__tests__/**'],
      bundleTypes: true,
    }),
  ],
  build: {
    target: 'es2023',
    outDir: 'dist',
    emptyOutDir: true,
    // Source maps stay out of the published package (PLAN.md §5 Phase 3).
    sourcemap: false,
    minify: true,
    lib: {
      entry: { index: entry('index.ts') },
      formats: ['es'],
      fileName: (_format, name) => `${name}.js`,
    },
  },
  // Workers as ES modules: the analysis worker import()s MediaPipe's loader.
  worker: { format: 'es' },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
  },
});

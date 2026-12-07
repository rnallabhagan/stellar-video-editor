import { fileURLToPath } from 'node:url';
import type { Alias } from 'vite';

/** An absolute path under src/. */
export const srcPath = (file: string): string =>
  fileURLToPath(new URL(`./src/${file}`, import.meta.url));

/**
 * The copied core, media and editor code import these package names; they
 * map to folders of this package (same mapping as `paths` in tsconfig.app.json).
 */
export const aliases: Alias[] = [
  { find: /^stellar-core\/(.*)$/, replacement: srcPath('core/$1') },
  { find: /^stellar-media-web$/, replacement: srcPath('media/index.ts') },
  { find: /^stellar-edition$/, replacement: srcPath('editor/app/noAddOn.ts') },
  // The React wrapper's import of the editor (a separate file when built).
  {
    find: /^stellar-video-editor-entry$/,
    replacement: srcPath('index.ts'),
  },
];

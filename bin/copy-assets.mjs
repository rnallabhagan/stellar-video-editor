#!/usr/bin/env node
/**
 * Copies the editor's assets (workers, fonts, music, face model) into a
 * folder the host app serves, e.g. its public folder:
 *
 *   npx stellar-video-editor-assets public/stellar
 *
 * The editor then loads them from `config.assetsUrl` (default `/stellar/`).
 * Run it again after every update of the package: the workers' file names
 * change with each version.
 *
 * Options:
 *   --no-faces   leave out the face model and its runtime (about 18 MB);
 *                only Advanced mode uses them.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: stellar-video-editor-assets <folder> [--no-faces]';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}
const unknown = args.filter(a => a.startsWith('-') && a !== '--no-faces');
const folders = args.filter(a => !a.startsWith('-'));
if (unknown.length > 0 || folders.length !== 1) {
  console.error(USAGE);
  process.exit(1);
}
const withFaces = !args.includes('--no-faces');

const source = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'dist',
  'assets',
);
if (!existsSync(source)) {
  console.error(`stellar-video-editor-assets: ${source} is missing.`);
  process.exit(1);
}
const target = resolve(folders[0]);
mkdirSync(target, { recursive: true });

// Workers of an older version would only pile up: they go first.
rmSync(join(target, 'workers'), { recursive: true, force: true });
if (!withFaces)
  rmSync(join(target, 'models'), { recursive: true, force: true });

for (const part of ['workers', 'fonts', 'music', 'models']) {
  if (part === 'models' && !withFaces) continue;
  cpSync(join(source, part), join(target, part), { recursive: true });
}
console.log(
  `Copied the editor's assets to ${target}${
    withFaces ? '' : ' (without the face model)'
  }.`,
);

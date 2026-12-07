/**
 * Copies MediaPipe's runtime (loader + wasm) from node_modules into
 * public-assets/models, next to the face model, so the editor's assets are
 * complete. The files are large and come from a dependency: not in git.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const runtime = dirname(
  require.resolve('@mediapipe/tasks-vision/vision_wasm_module_internal.wasm'),
);
const target = 'public-assets/models';
mkdirSync(target, { recursive: true });
for (const file of [
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
]) {
  copyFileSync(join(runtime, file), join(target, file));
  console.log(`copied ${file} → ${target}/`);
}

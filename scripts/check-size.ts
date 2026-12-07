/**
 * Fails the build when a published entry is over its gzip budget
 * (PLAN.md §5 Phase 3: editor entry ≤ 1.5 MB gzip, without assets).
 */
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGETS: Record<string, number> = {
  'dist/index.js': 1.5 * 1024 * 1024,
};

let failed = false;
for (const [file, budget] of Object.entries(BUDGETS)) {
  if (!existsSync(file)) {
    console.error(`size: ${file} is missing; run the build first.`);
    failed = true;
    continue;
  }
  const size = gzipSync(readFileSync(file)).length;
  const ok = size <= budget;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${file}: ${(size / 1024).toFixed(
      1,
    )} KiB gzip (budget ${(budget / 1024).toFixed(0)} KiB)`,
  );
  if (!ok) failed = true;
}
process.exit(failed ? 1 : 0);

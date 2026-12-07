/**
 * Fails the build when the published JavaScript is over its gzip budget:
 * the editor (its entry and chunks, without workers and assets) at most
 * 1.5 MB, the React wrapper at most 5 KB.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KIB = 1024;
const BUDGETS: {
  label: string;
  files: (names: string[]) => string[];
  budget: number;
}[] = [
  {
    label: 'editor (index.js + editor-*.js)',
    files: names =>
      names.filter(n => n === 'index.js' || /^editor-.*\.js$/.test(n)),
    budget: 1.5 * KIB * KIB,
  },
  {
    label: 'React wrapper (react.js)',
    files: names => names.filter(n => n === 'react.js'),
    budget: 5 * KIB,
  },
];

if (!existsSync('dist')) {
  console.error('size: dist/ is missing; run the build first.');
  process.exit(1);
}
const names = readdirSync('dist');
let failed = false;
for (const { label, files, budget } of BUDGETS) {
  const picked = files(names);
  if (picked.length === 0) {
    console.error(`FAIL ${label}: no files; run the build first.`);
    failed = true;
    continue;
  }
  const size = picked.reduce(
    (sum, name) => sum + gzipSync(readFileSync(`dist/${name}`)).length,
    0,
  );
  const ok = size <= budget;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${label}: ${(size / KIB).toFixed(
      1,
    )} KiB gzip (budget ${(budget / KIB).toFixed(0)} KiB)`,
  );
  if (!ok) failed = true;
}
process.exit(failed ? 1 : 0);

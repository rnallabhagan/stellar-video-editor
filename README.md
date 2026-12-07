# @codestellar/stellar-video-editor

An embeddable, on-device web video editor. The host app passes in videos; the editor analyses them, makes a beat-cut edit, lets the user refine it, and hands back one MP4 `Blob` on export. Nothing is uploaded: the host decides what to do with the file.

> **Status:** early development. The public API is not stable yet. Integration docs will ship in `INTEGRATION.md` with the first release.

Proprietary — © 2026 Codestellar Technologies Private Limited. All rights reserved.

## Development

Requires Node ≥ 22.18 and Yarn 1.

```bash
yarn install
yarn verify   # lint, format check, typecheck, tests, build, size budget
```

| Script           | What it does                             |
| ---------------- | ---------------------------------------- |
| `yarn build`     | Library build to `dist/` (ESM + `.d.ts`) |
| `yarn typecheck` | TypeScript, strict                       |
| `yarn lint`      | ESLint                                   |
| `yarn test`      | Vitest                                   |
| `yarn format`    | Prettier                                 |
| `yarn size`      | Gzip size budget for `dist/`             |

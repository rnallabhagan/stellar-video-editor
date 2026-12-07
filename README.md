# @codestellar/stellar-video-editor

An embeddable, on-device web video editor. The host app passes in videos; the editor analyses them, makes a beat-cut edit, lets the user refine it, and hands back one MP4 `Blob` on export. Nothing is uploaded: the host decides what to do with the file.

> **Status:** before 0.1.0. How to integrate the editor: [`INTEGRATION.md`](INTEGRATION.md). Third-party software and content: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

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
| `yarn e2e`       | Build, then Playwright end-to-end tests  |
| `yarn release`   | Publish (runs verify and e2e first)      |

## End-to-end tests

`yarn e2e` builds the package and runs `e2e/` in Chromium against a host page (`e2e/fixtures/page`) served by `e2e/server.ts`, with no COOP/COEP headers. The server also acts as a second origin, for CORS, Range and token cases. Set `E2E_WEBKIT=1` to run WebKit too. Install the browsers once with `npx playwright install chromium webkit`.

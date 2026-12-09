# Source of the copied code

Parts of this package were copied once from the Stellar Cut monorepo (Codestellar Technologies Private Limited), so later changes there can be compared with this copy.

- Repository: `cst-video-editor`, branch `main`
- Commit: `7b72db5` (7 Dec 2026)

| This package                                          | Copied from                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `src/core/`                                           | `packages/core/src/`                                          |
| `src/assets/text/`                                    | `packages/core/assets/text/`                                  |
| `src/media/`                                          | `packages/stellar-media-web/src/`                             |
| `src/assets/models/`                                  | `packages/stellar-media-web/assets/models/`                   |
| `src/editor/features/`                                | `apps/web/src/features/{making-video,edit-video,best-parts}/` |
| `src/editor/{ui,theme,styles,i18n,platform,storage}/` | `apps/web/src/…`                                              |
| `src/editor/app/services.ts`, `servicesContext.ts`    | `apps/web/src/app/`                                           |
| `src/editor/test/`                                    | `apps/web/src/test/`                                          |
| `public-assets/fonts/`                                | `apps/web/src/assets/fonts/`                                  |
| `public-assets/music/`                                | `apps/mobile/android/app/src/main/assets/music/`              |

## Changes made while copying

- Package imports (`stellar-core/*`, `stellar-media-web`, `stellar-edition`) map to folders of this package through `tsconfig.app.json` `paths` and `vite.aliases.ts`; the copied files keep their import lines.
- Not copied: `platform/pickVideos.ts`, `platform/bundledMedia.ts`, `storage/mediaLibrary.ts`, `theme/tokensCss.ts` and their tests. Replaced by `src/editor/host/` (the host's videos, in memory; bundled music from the host's assets URL) and the checked-in `styles/tokens.css`.
- `react-router`, the Chosen clips feature and the page title are replaced by temporary stand-ins in `src/editor/temporary/`.
- `EditVideoScreen.tsx`: the player timeline reads the settled edit directly instead of through a ref read during render (same behaviour; fixes a React hooks lint error present in the source).
- Prettier formatting applied to 6 files that weren't formatted in the source.
- Tests removed because the feature isn't part of the package: `theme-init.js` agreement (a page script) and "next visit: the videos need access again" (videos aren't kept between visits).

## Ported later

- 9 Dec 2026 — drawn looks (Drawing, Cartoon, Smooth, Painting, Watercolour, Comic, Neon), source commits `199a9d1`, `46c20bb`, `1fa6c71` (web/core parts only): `core/catalog/looks/filters.ts`, `media/render/{drawnLook,lookLut,compositor}.ts`, `media/thumbnails/thumbnails.ts` (drawn swatches, kept on this package's `applyRecipeToPixels` and `sourceOf`), `core/engine/__tests__/look.test.ts`. Not yet ported from after `7b72db5`: title clips and 3D text (`dd5cece`), highlight scoring/placement (`f33ee15`, `f36fca3`), Cut on the beat re-make (`3f8a455`).

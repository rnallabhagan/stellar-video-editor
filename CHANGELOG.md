# Changelog

All notable changes to this package are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Public input contract types: `VideoInput` (`File`, `Blob`, `FileInput`, `UrlInput`, `LoaderInput`), `InputLimits`, `EditorErrorCode`.
- `EditorError` and `isEditorError`.
- `createStellarEditor(element, { files, config, onExport, onClose, onError, onRequestFiles })` returns `{ export(), requestClose(), destroy() }`. The editor runs in its own shadow root and never touches the host page's URL, styles, `html` / `body` or title.
- `@codestellar/stellar-video-editor/react`: `<StellarEditor>` for React 17 and later, with a ref that has `export()` and `requestClose()`.
- `isEditorSupported()`.
- Every `VideoInput` kind is accepted: `File`, `Blob`, `{ type: 'file' }`, `{ type: 'url' }` and `{ type: 'loader' }`. Inputs are checked before mounting, and `config.limits` can lower the defaults. Videos that can't be read go to `onError` with their `inputId`.
- `{ type: 'url' }` videos are read in pieces with HTTP Range requests as the editor needs them, never downloaded whole. One shared cache per video means each part is fetched once, even though the probe, the analysis and player workers, stills and sound all read it. A headers function is called before every request, so short-lived tokens can be refreshed. A server that doesn't answer ranges is read whole, within the size limit. `blob:` URLs are read whole. Cross-origin servers must expose `Content-Range`, or the host passes `sizeBytes`. When a URL needs headers, Trim shows still frames instead of playing the clip.
- Export hands an in-memory MP4 to `onExport`, then shows "Finishing…" and "Video ready". If `onExport` rejects, the user can try again. Videos longer than 10 minutes can't be exported.
- `EditorConfig`: type, aspect, length, style, quality, frame rate, theme, editing mode, assets URL, file name and limits.
- Advanced mode loads the face model and the MediaPipe runtime from `<assetsUrl>models/` the first time it looks for faces. Standard mode never downloads them.

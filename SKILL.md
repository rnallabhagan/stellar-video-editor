---
name: stellar-video-editor
description: Use when adding, configuring or debugging @codestellar/stellar-video-editor in a web app — mounting the editor (React, Ionic or plain JS), passing videos (File, URL, loader), offering the host's own songs (onRequestMusic, config.music), serving its assets, handling onExport / onClose / onError, or reading its error codes.
---

# Stellar video editor

An on-device video editor for web apps. The host passes videos in; the editor makes an edit cut to music, the user refines it, and the host gets one MP4 `Blob` back. The full guide is `INTEGRATION.md` in the package (`node_modules/@codestellar/stellar-video-editor/INTEGRATION.md`). Read it before writing integration code.

## Checklist for an integration

1. **Install** from the private registry (`.npmrc`: `@codestellar:registry=https://npm.pkg.github.com`).
2. **Assets:** run `npx stellar-video-editor-assets public/stellar` (add it as `postinstall`). Rerun it after every package update. If the assets aren't served at `/stellar/`, set `config.assetsUrl`.
3. **Support check:** render the editor only if `isEditorSupported()` returns true.
4. **Mount** only while open, in a container with a real height (for example `position: fixed; inset: 0`). React: `<StellarEditor>` from `@codestellar/stellar-video-editor/react`. Plain JS: `createStellarEditor(element, options)`, and always call `destroy()` when removing it.
5. **Inputs:** 1–20 `VideoInput`s.
   - `File` / `Blob` for local files.
   - `{ type: 'url', url, headers? }` for cloud storage. It needs Range support (206) and CORS with `Access-Control-Expose-Headers: Content-Range`, or pass `sizeBytes`.
   - `{ type: 'loader', name, load(signal) }` when the app downloads the video itself.
   - Give inputs a stable `id`.
6. **Results:**
   - `onExport({ blob, fileName, durationSec, width, height })` may return a promise; the editor shows "Finishing…" until it resolves.
   - `onClose({ reason })` gives `'exported' | 'user' | 'cancelled' | 'failed'`; unmount the editor then.
   - `onError(EditorError)` reports problems the editor carried on after, such as one unreadable video.
7. **Add clips:** pass `onRequestFiles(request)` to show your own picker. Respect `request.maxCount`, mark `request.selectedIds`, and close your picker when `request.signal` aborts. Return `loader` inputs that use your own API client (headers, tokens), or `url` inputs with a `headers` function. Never download before returning.
8. **Music from the host:** pass `onRequestMusic(request)` (your song picker; return one `AudioInput`) and/or `config.music` (up to 10 songs). An `AudioInput` is a `VideoInput` plus `title`, `artist` and optional `beats` hints. Songs: MP3/AAC/Opus/WAV, at most 10 minutes and 100 MB. Use the same `loader` / `url` + `headers` pattern for your API.
9. **Closing from the app** (modal swipe, back button): call `requestClose()`. It asks the user before discarding an edit and resolves `true` if the editor closed.

## Rules

- `files` and `config` are read once at mount. For a new edit, remount (a new React `key`).
- The editor runs in a shadow root. Don't try to style its insides; it doesn't touch the host page.
- No COOP/COEP headers are needed. Don't precache `music/` and `models/` in a service worker.
- Errors are `EditorError` with `code` and, per video, `inputId`. Use `isEditorError()`. The codes are listed in `INTEGRATION.md` section 6.
- Don't pass `http:` URLs (only `https:` and `blob:`). Use a `loader` for anything the browser can't fetch directly with CORS.

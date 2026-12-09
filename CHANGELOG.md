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
- `npx stellar-video-editor-assets <folder> [--no-faces]` copies the editor's assets (workers, fonts, music, face model) into the host's public folder. The workers now load from `<assetsUrl>workers/`, like the other assets. Their file names carry the build's hash, and on another origin they start through a small local worker.
- Drawn looks in Filters: Drawing, Cartoon, Smooth, Painting, Watercolour, Comic and Neon, the same in the live preview, export and the filter swatches.
- `config.limits.maxDurationSec` is enforced: a longer video is left out and reported as `E_FILE_TOO_LARGE`.
- `onRequestFiles` gets a `MediaRequest` (`kind`, `maxCount`, `selectedIds`, `signal`), so the host's picker can cap the selection, mark the videos already in the edit and close when the editor cancels. While it's open, the editor is dimmed, inert and paused, with a Cancel button (Escape works too). A late answer after Cancel is ignored, and a picker that throws is reported as `E_URI_ACCESS`.
- Music from the host's library: `onRequestMusic(request)` (the host's song picker, from the Music dialog's From your library…) and `config.music` (up to 10 songs offered from the start). `AudioInput` is any `VideoInput` kind plus `title`, `artist` and optional `beats` hints (`BeatHints`). Songs are decoded a block at a time in the analysis worker to find their tempo, beats and downbeats (about a second for a 4-minute song), with a confidence score: a song without a steady beat is cut freely and the dialog says so. The edit starts at the song's loudest 30 seconds, on a downbeat, and Start at moves it. Songs over `limits.maxAudioSizeBytes` (100 MB) or `limits.maxAudioDurationSec` (600 s) are refused. At most 30 songs are kept per session.
- The editor's dialogs step aside while the host's picker is open, so a modal dialog never blocks it.
- A touch layout when the editor is narrower than 720 px (phones), replacing the old watch-only narrow view. It has a compact top bar (Close, the settings chip, Undo, Redo, Export), the timeline without track heads, and a tool bar at the bottom: Add clips, Music, Style, Text and Filters for the edit, or, once a clip is picked, Trim, Split, Speed, Best part, Filters, Effects, Transition and More. The picked clip's name, Delete and Done sit above its lanes, so the timeline never moves under a finger. Tools, Trim, Speed and Video settings open in the space below the picture. On the timeline, a swipe scrolls, a long press lifts a clip to move it, and two fingers zoom. The full-screen button is hidden where the browser can't use it (iPhone Safari). Best parts on a phone is one scrolling page: the part playing and Keep / Drop first, then the videos, with Update edit pinned at the bottom. Dialogs (Music, Export) open as bottom sheets that scroll, keep clear of the home indicator, and don't open the keyboard until a text field is tapped. Making video keeps clear of the notch.
- `INTEGRATION.md`, `SKILL.md` and `THIRD_PARTY_NOTICES.md` ship with the package.
- Playwright end-to-end tests (`yarn e2e`) in Chromium and, with `E2E_WEBKIT=1`, WebKit.

### Changed

- Inputs take `thumbnailUrl`, `durationSec` and `sizeBytes` hints (any kind). A `loader`'s `load(signal, onProgress)` gets a progress callback and may return a `Response`, read by the editor with progress; it is called again on Retry.
- The editor opens on the timeline as soon as it mounts, without waiting for any video. Each input gets a tile in your order with its thumbnail, name and download progress ("45% Loading"), then its analysis progress. The edit is made from the first video ready and the others join it in place, keeping the user's changes. Play, Export and Best parts wait until every video is in ("Waiting for 3 videos…"). A video that fails keeps its tile with Retry and Remove; the editor closes with `'failed'` only when every video fails. The edit never plays by itself.
- A video downloaded as a `Response` of known size (a `loader`'s, or a URL whose server doesn't answer ranges) is analysed while it downloads: the analysis reads the frames that are in and waits for the rest. The tile shows the analysis percentage with a fainter bar for the download. Once it's all in, the editor keeps the finished file.
- Add clips works like opening: as soon as the host's picker answers, each picked video gets a tile on the timeline with its thumbnail and name. The tile shows "45% Loading" while it downloads, then "45% Analysing" on the same bar, then the video's highlights replace it. The editor stays usable meanwhile (the "Adding N clips…" cover is gone); Play, Export and Best parts wait until the new clips are in. A video that fails keeps its tile with Retry (downloads it again) and Remove. The tiles of the first videos show their analysis percentage too.
- Videos are analysed while they download: a loader that returns a `Response`, or a URL read whole, is analysed as its bytes arrive instead of after the whole file is in, which saves the most on big files. Two videos are analysed at once; the others show "Waiting" until their turn.
- Zoom (the buttons, the slider, Fit and two-finger pinch) is off while videos are loading or being analysed, so the timeline doesn't jump as tiles turn into clips.
- Swiping a zoomed timeline on a phone no longer stutters: the timeline's touch listeners are passive, and a lifted clip or a pinch locks the scroll instead of blocking every touch move.
- Add clips (the host's picker or the editor's +) puts in each new video's highlights, its best moments cut on the beat in its own time order (up to 4), instead of only its single best moment.

### Fixed

- Changing the edit (a filter, an effect, a trim) no longer flashes the first clip in the preview before showing the new frame. The player reloads straight at the playhead: `WebPlayer.load(timeline, atSec)`.
- Filters opens without freezing a phone. Its swatches share one decoded frame, run each filter without a throwaway array per pixel, are made one after another and drawn at most once a frame, and are kept for the last few clips, so reopening Filters is instant.
- Opening an edit no longer waits for every clip's picture. The timeline shows as soon as the edit is open; clips without their picture yet show a soft sweep, and pictures fill in as they're made. With many clips on a phone, the timeline used to stay empty behind "making thumbnails 5 of 12".
- On a phone, the edit opens paused on its first frame, so playback doesn't compete with the pictures being made. A desktop still starts playing.
- Bundled music loads in app web views (Capacitor on iOS, `capacitor://`), which serve the app's own files with status 0 and no headers. The edit no longer says it "can't play in this browser" there. Status 0 is accepted only for non-http(s) URLs.
- `export()` called while the edit's preview was still loading was ignored. Export now opens as soon as it can.
- Closing the editor while its sound was playing left an unhandled "Input has been disposed" error on the page.
- A failed export said "the video encoder stopped" whatever went wrong. The dialog now gives the reason: no H.264 or AAC encoder (checked before starting), the music couldn't be loaded (including a server answering with a web page), a clip couldn't be read, a stall, or an encoder failure. It shows the technical detail in small print, reports the failure to `onError` (`E_NO_ENCODER`, `E_ASSETS`, `E_URI_ACCESS`, `E_STALLED`, `E_RENDER`, `E_OOM`) and logs it with `console.error`.

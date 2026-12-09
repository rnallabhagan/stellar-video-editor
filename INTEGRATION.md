# Integrating the Stellar video editor

`@codestellar/stellar-video-editor` is a video editor that runs inside your web app. You give it videos; it makes an edit cut to music, the user refines it, and you get one MP4 back as a `Blob`. Everything happens on the user's device: nothing is uploaded, and the editor makes no network requests except for its own assets and the video URLs you pass in.

This guide covers installing the package, serving its assets, mounting it (React, Ionic or plain JavaScript), the inputs it takes, the results and errors it gives back, and browser support.

## 1. Install

The package is in Codestellar's private npm registry on GitHub Packages. Add an `.npmrc` next to your `package.json`, with a GitHub token that has `read:packages` access:

```ini
@codestellar:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_PACKAGES_TOKEN}
```

Then:

```bash
npm install @codestellar/stellar-video-editor
# or: yarn add @codestellar/stellar-video-editor
```

The React component needs React 17 or later in your app. The editor itself brings its own copy of React, so it doesn't depend on your version, and apps without React can use the plain JavaScript API.

## 2. Serve the editor's assets

The editor loads its workers, fonts, music and face model from your app's own server. Copy them into your public folder:

```bash
npx stellar-video-editor-assets public/stellar
```

Run this again after every update of the package, because the worker file names change with each version. A good place is a `postinstall` script:

```json
{ "scripts": { "postinstall": "stellar-video-editor-assets public/stellar" } }
```

The editor looks for the assets at `/stellar/` by default. If you serve them somewhere else, pass `config.assetsUrl` (for example `'/static/stellar/'`, or a CDN URL).

| Folder     | Size       | Loaded                                                   |
| ---------- | ---------- | -------------------------------------------------------- |
| `workers/` | about 1 MB | when the editor opens                                    |
| `fonts/`   | 1.3 MB     | when the editor opens                                    |
| `music/`   | 23 MB      | when a track plays or is exported                        |
| `models/`  | 18 MB      | only in Advanced mode, the first time it looks for faces |

If you never use Advanced mode, you can leave the face model out with `npx stellar-video-editor-assets public/stellar --no-faces`.

Assets on another origin (a CDN) must be served with CORS headers that allow your app's origin.

**Service workers:** don't precache `music/` or `models/`. Cache them on first use instead.

**No special headers needed.** The editor doesn't need cross-origin isolation (no COOP/COEP headers).

## 3. Mount the editor

### React

```tsx
import { useRef, useState } from 'react';
import {
  StellarEditor,
  isEditorSupported,
  type StellarEditorRef,
} from '@codestellar/stellar-video-editor/react';

function EditVideos({ files }: { files: File[] }) {
  const [open, setOpen] = useState(false);
  const editor = useRef<StellarEditorRef>(null);

  if (!isEditorSupported()) return <p>This browser can’t edit videos.</p>;
  return open ? (
    <div style={{ position: 'fixed', inset: 0 }}>
      <StellarEditor
        ref={editor}
        files={files}
        config={{ type: 'reel', lengthSec: 30, quality: '1080p' }}
        onExport={async ({ blob, fileName }) => {
          await uploadToYourStorage(blob, fileName);
        }}
        onClose={() => setOpen(false)}
        onError={error => console.warn(error.code, error.message)}
      />
    </div>
  ) : (
    <button onClick={() => setOpen(true)}>Make a video</button>
  );
}
```

- The editor fills its parent element. Give the parent a real height, for example a full-screen container.
- `files` and `config` are read once, when the editor mounts. For another edit, remount it (for example with a new `key`).
- Mount the editor only while it's open. Unmounting it frees its decoders and workers.
- The ref has `export()`, which opens Export as if the user pressed it, and `requestClose()`. Both are described in section 5.

### Ionic (React)

```tsx
<IonModal
  isOpen={open}
  canDismiss={async () => (await editorRef.current?.requestClose()) ?? true}
  style={{ '--width': '100%', '--height': '100%' }}
>
  {open && (
    <StellarEditor
      ref={editorRef}
      files={files}
      config={{ type: 'reel' }}
      onExport={async ({ blob, fileName }) =>
        uploadToYourStorage(blob, fileName)
      }
      onClose={() => setOpen(false)}
    />
  )}
</IonModal>
```

- Don't put the editor inside a scrolling `IonContent`.
- Closing goes through `requestClose()`, so a swipe can't close the modal by accident. If the user has an edit on screen, they're asked whether to discard it first.

### Plain JavaScript

```ts
import {
  createStellarEditor,
  isEditorSupported,
} from '@codestellar/stellar-video-editor';

const editor = createStellarEditor(document.getElementById('editor')!, {
  files,
  config: { type: 'reel' },
  onExport: async ({ blob, fileName }) => uploadToYourStorage(blob, fileName),
  onClose: ({ reason }) => editor.destroy(),
  onError: error => console.warn(error.code, error.message),
});

// Later, from your own UI:
editor.export();
await editor.requestClose();
editor.destroy(); // always call this when you remove the editor
```

`createStellarEditor` throws an `EditorError` straight away, before anything is shown, if the browser can't run the editor or the input is wrong.

The editor runs inside its own shadow root. Your page's styles don't reach it, and it doesn't change your page: no global styles, no changes to `<html>`, `<body>`, the title or the URL.

### Phones and narrow spaces

When the editor's own element is narrower than 720 px, it switches to its touch layout: the picture, a swipeable timeline (a long press moves a clip, two fingers zoom it), and a tool bar at the bottom whose tools open in the space below the picture. The editor's width decides this, not the window's, so a narrow side panel on a desktop also gets the touch layout.

On a phone, the host page must have a viewport tag, or the browser lays the page out 980 px wide and the editor shows its desktop layout:

```html
<meta
  name="viewport"
  content="width=device-width, initial-scale=1, viewport-fit=cover"
/>
```

`viewport-fit=cover` lets the editor keep its bars clear of the notch and the home indicator when it fills the screen.

## 4. Videos in: `files`

Pass 1 to 20 videos. Each one can be any of these:

| You have                                              | Pass                                                     | Notes                                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A file on the device (file picker, camera, IndexedDB) | the `File` or `Blob` itself, or `{ type: 'file', file }` | Fastest: nothing is copied.                                                                     |
| A video in cloud storage                              | `{ type: 'url', url }`                                   | Read in pieces with HTTP Range requests, as the editor needs them. It's never downloaded whole. |
| A video behind your own SDK, auth or encryption       | `{ type: 'loader', name, load }`                         | Its tile on the timeline shows "45% Loading" while `load` runs.                                 |

Every input object can also have:

- `id`: your own id. It comes back in errors (`error.inputId`). Pass a stable id to let the editor reuse its analysis of the same video next time.
- `name`: the name shown in the editor. Default: the file name, or the last part of the URL.
- `thumbnailUrl`: a picture of the video (`https:`, `blob:` or `data:`), shown on its tile while it loads.
- `durationSec`: its length, if you know it. A hint only: the editor measures the video once it's read.
- `sizeBytes`: its size in bytes. A URL input uses it when `Content-Range` isn't exposed; any input uses it to show download progress, and one over `limits.maxFileSizeBytes` is refused before it's read.

**The timeline opens at once.** The editor doesn't wait for your videos. Each one gets a tile on the timeline in the order you passed them, with its thumbnail, name and progress: "45% Loading" while it downloads, then "45% Analysing" (two videos are analysed at once; the others show "Waiting"). Zoom is off until every tile is in. Videos added later through `onRequestFiles` (Add clips) get their tiles the same way, as soon as your picker answers. The edit shows and plays as soon as the first video is read; later videos join it as they're read, without undoing anything the user changed and without stopping playback. Export and Best parts wait until every video is in ("Waiting for 3 videos…"); videos still loading, being analysed or failed don't hold Play back. A video that fails keeps its tile with Retry and Remove, and is reported to `onError`. The editor closes with reason `'failed'` only when every video failed.

### URL inputs

```ts
{
  type: 'url',
  url: 'https://storage.example.com/videos/beach.mp4',
  // Static headers, or a function called before every request:
  headers: async () => ({ Authorization: `Bearer ${await getFreshToken()}` }),
  credentials: 'omit', // the default; or 'include' for cookies
  sizeBytes: 123456789, // needed if Content-Range isn't exposed (see below)
}
```

- `https:` and `blob:` URLs only.
- A headers function is called before every request, so short-lived tokens can be refreshed. Signed URLs must stay valid for the whole editing session, which can be 30 minutes or more.
- Your storage server must answer Range requests with `206 Partial Content`. A server that ignores Range is still read, but whole (within the size limit).
- On another origin, your storage needs these CORS headers:
  - `Access-Control-Allow-Origin: <your app's origin>`
  - `Access-Control-Allow-Headers: Range, Authorization` (plus any other header you send)
  - `Access-Control-Expose-Headers: Content-Range`. Without it, pass `sizeBytes`.

If your storage can't meet these, use a `loader` input instead.

### Loader inputs

```ts
{
  type: 'loader',
  name: 'Beach.mp4',
  load: async (signal: AbortSignal, onProgress?: (fraction: number) => void) => {
    const blob = await mySdk.download(videoId, { signal, onProgress });
    return blob;
  },
}
```

Return a `Blob`, or a `Response` (from `fetch`): the editor reads a `Response` itself and shows its progress from `Content-Length` (or `sizeBytes`). **Prefer a `Response` when the size is known:** the editor starts analysing the first frames while the rest downloads, so a video is ready about when its download ends instead of a whole analysis later. This works best for MP4s with their index at the start ("fast start", `ffmpeg -movflags +faststart`); a file with its index at the end is analysed once it's all in. With a `Blob`, call `onProgress(0…1)` as it downloads if you can; otherwise the tile shows "Loading…".

`load` is called once per mount, and again each time the user taps Retry after it failed. Its `signal` aborts when the user cancels, the editor closes or you call `destroy()`.

### Limits

By default the editor takes at most 20 videos, each up to 4 GB and 1 hour long, and songs up to 100 MB and 10 minutes. You can lower these limits, but not raise them:

```ts
config: {
  limits: {
    maxFiles: 10,
    maxFileSizeBytes: 2 * 1024 ** 3,
    maxDurationSec: 600,
    maxAudioDurationSec: 300,
    maxAudioSizeBytes: 50 * 1024 ** 2,
  },
}
```

### What the editor promises about your inputs

- It only reads them. It never changes, uploads or revokes anything you pass in, including your `blob:` URLs. It lets go of all of them on `destroy()`.
- It detects formats from the bytes, not from file names. Supported containers: MP4, MOV, M4V and WebM. Supported codecs: H.264, HEVC (where the browser can decode it), VP9 and AV1, with AAC or Opus audio, or no audio.
- URLs, headers and tokens stay in memory. They're never stored, logged or put in error messages.
- If some videos can't be read, the editor carries on with the others and reports each failed one through `onError`. If none can be read, it closes with `reason: 'failed'`.

### Adding clips later

To let the user add clips while editing, pass `onRequestFiles`. The editor calls it when the user presses Add clips. Show your own picker over your own library, and return the chosen videos as `VideoInput`s, or an empty array if the user cancelled. Without `onRequestFiles`, there's no Add clips button.

```tsx
onRequestFiles={async ({ maxCount, selectedIds, signal }) => {
  const picked = await openLibraryPicker({ maxCount, selectedIds, signal });
  return picked.map(item => ({
    type: 'loader',
    id: item.id,
    name: item.title,
    // Your own API client, with your own headers and tokens.
    load: s => myApi.downloadVideo(item.id, { signal: s }),
  }));
}}
```

The editor passes a `MediaRequest`:

- `kind`: `'video'`.
- `maxCount`: how many more videos the edit can take (`limits.maxFiles` minus the clips already in it). Don't let the user pick more; extras are refused with `E_TOO_MANY_FILES`.
- `selectedIds`: the `id`s of the videos already in the edit, so your picker can mark them. Only inputs you gave an `id` are listed.
- `signal`: aborts when the user presses Cancel in the editor or presses Escape, or the editor closes. Close your picker then. Whatever the promise resolves to after that is ignored.

While the promise is pending, the editor is dimmed with "Choosing videos from your library…" and a Cancel button. It takes no clicks or shortcuts, so your picker can sit on top of it (a modal, a sheet or a new route) and take focus. Only one pick runs at a time.

**Your API, your credentials.** The editor never calls your API itself. Return each video as a `loader` when your own client fetches it (with its own headers, tokens, retries and refresh), or as a `url` with a `headers` function when your storage answers Range requests. A headers function is called before every request, so it can hand out a fresh token each time. Both are read only when the user actually uses that video.

**Large libraries.** The editor only sees the videos the user picks, never your whole library. Your picker should page or virtualise its own list, and return only the picked items. Don't download anything before you return: a `loader` or `url` input is read lazily.

If your picker throws, the editor reports `E_URI_ACCESS` ("Your picker failed.") through `onError` and carries on.

### Music from your library

Users can cut their edit to your own songs as well as the editor's bundled tracks. There are two ways in, and you can use both.

**Your picker** (`onRequestMusic`). In the Music dialog, From your library… calls it with a `MediaRequest` (`kind: 'audio'`, `maxCount: 1`, `selectedIds`: the ids of your songs the editor already has, and `signal`). Show your picker and return one `AudioInput`, or an empty array if the user cancelled. While your picker is open, the editor steps aside exactly as for Add clips: its own dialog closes, so your picker can be used, and it comes back after.

```tsx
onRequestMusic={async ({ selectedIds, signal }) => {
  const song = await openSongPicker({ selectedIds, signal });
  if (!song) return [];
  return [{
    type: 'loader',
    id: song.id,
    name: song.fileName,
    title: song.title,
    artist: song.artist,
    // Your own API client, with your own headers and tokens.
    load: s => myApi.downloadSong(song.id, { signal: s }),
  }];
}}
```

**Songs from the start** (`config.music`). Up to 10 songs, shown under Your music. They're read one at a time once the edit is made, so they don't slow it down.

```ts
config: {
  music: [
    { type: 'url', url: 'https://cdn.example.com/songs/sunrise.mp3', id: 's-81', title: 'Sunrise', artist: 'Mira' },
  ],
}
```

An `AudioInput` is any `VideoInput` kind (a `File`/`Blob`, `url` or `loader`, with the same rules about Range, CORS and headers) plus:

- `title`: shown in the list. Default: the input's `name`.
- `artist`: shown under the title.
- `beats`: beat times you already know, `{ beats: number[], downbeats?: number[], bpm?: number }` in seconds. The editor then doesn't look for them. If they can't be used (fewer than 8, not ascending, downbeats not on beats), you get `E_INVALID_INPUT` through `onError` and the beats are found from the sound instead.

What happens to a song:

1. Files over `maxAudioSizeBytes` (default 100 MB) are refused before they're read. Songs over `maxAudioDurationSec` (default 600 s) are refused after reading only their headers.
2. The editor decodes the song a block at a time, in a worker, and finds its tempo, beats and downbeats. That takes about a second for a 4-minute song. Memory stays small however long the song.
3. The edit starts at the song's loudest 30 seconds, on a downbeat. The user can move the start with Start at.
4. A song without a steady beat (speech, ambient, free-time music) is still used, but the cuts don't follow it, and the Music dialog says so.

Formats: MP3, AAC (M4A), Opus (WebM or Ogg) and WAV, when the browser can decode them. MP3 and Opus are tested in Chromium and AAC in Chrome. A browser that can't decode a song's format reports `E_UNSUPPORTED_CODEC`. A song that can't be used is reported through `onError` with its `inputId`, and the editor carries on.

**Large libraries.** The editor only sees the songs the user picks (and up to 10 in `config.music`), never your whole catalogue. It keeps at most 30 of them per session, and lets go of the oldest one that isn't in the edit when there are more. A song is never read twice in one session: picking the same `id` again uses the one it has. Your picker should page or virtualise its own list.

## 5. Results

### `onExport(result)`

```ts
interface ExportResult {
  blob: Blob; // MP4: H.264 video, AAC audio
  fileName: string; // e.g. "Beach day.mp4" (config.fileName sets it)
  durationSec: number;
  width: number;
  height: number;
}
```

The editor shows "Finishing…" while the promise you return is pending. If it rejects, the user can try handing the video over again. Without `onExport`, the editor downloads the file instead. Exports are limited to 10 minutes.

### `onClose({ reason, error })`

| `reason`      | When                                                           |
| ------------- | -------------------------------------------------------------- |
| `'exported'`  | The user exported and pressed Done.                            |
| `'user'`      | The user closed the editor, or `requestClose()` was confirmed. |
| `'cancelled'` | The user cancelled while the edit was being made.              |
| `'failed'`    | Nothing could be made. `error` says why.                       |

After `onClose`, remove the editor. With React, unmount it; with plain JavaScript, call `destroy()`.

### Control from your app

- `export()` opens Export as if the user pressed it. If the edit is still loading, it waits until it's ready.
- `requestClose()` asks to close, as the user's Close button does. If an edit is on screen, the user is asked whether to discard it. It resolves `true` if the editor closes.
- `destroy()` (plain JavaScript only) removes the editor and stops its work. It's safe to call twice.

## 6. Errors

Errors are `EditorError` objects with `code`, `message` and, for errors about one video or song, `inputId`. Use `isEditorError(value)` to check one. Messages never contain URLs or tokens.

| Code                    | Meaning                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `E_UNSUPPORTED_BROWSER` | The browser lacks WebCodecs (see section 7).                                                            |
| `E_NO_FILES`            | `files` is empty.                                                                                       |
| `E_TOO_MANY_FILES`      | More videos than `maxFiles`.                                                                            |
| `E_INVALID_INPUT`       | An input is malformed: bad URL, duplicate `id`, a loader without a name, beat hints that can't be used… |
| `E_FILE_TOO_LARGE`      | Over a size or length limit (videos or songs).                                                          |
| `E_URI_ACCESS`          | A video or song couldn't be read (HTTP error, network, a loader that failed), or your picker threw.     |
| `E_DECODE`              | A video or song is damaged or can't be decoded.                                                         |
| `E_UNSUPPORTED_CODEC`   | The browser can't decode this video's or song's codec.                                                  |
| `E_NO_MOMENTS`          | Nothing usable was found in the videos.                                                                 |
| `E_CANCELLED`           | Loading was cancelled.                                                                                  |

**Export failures** are shown to the user in the Export dialog, with the technical reason in small print. They're also sent to `onError`, and logged with `console.error`:

- `E_NO_ENCODER`: the browser can't encode H.264 video or AAC audio. Firefox has no AAC encoder.
- `E_ASSETS`: the music couldn't be loaded from `assetsUrl`. Usually the assets weren't copied, or your server answers a missing file with your app's page.
- `E_URI_ACCESS`: a clip couldn't be read while exporting.
- `E_STALLED`: the browser stopped answering for 20 seconds.
- `E_RENDER`, `E_OOM`: the encoder failed, or ran out of memory.

The editor stays open, so the user can try again.

## 7. Browser support

The editor needs WebCodecs (`VideoDecoder`, `VideoEncoder`, `AudioDecoder`, `AudioEncoder`), `OffscreenCanvas` and module workers. Check with `isEditorSupported()` before showing the editor.

| Browser                          | Status                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Chrome / Edge desktop            | Tested                                                                                                        |
| Safari (WebKit)                  | Tested in Playwright's WebKit on macOS; device testing still to do                                            |
| Chrome on Android, Safari on iOS | Device testing still to do                                                                                    |
| Firefox                          | Editing works (Playwright's Firefox on macOS). **Export doesn't work yet**: Firefox has no AAC audio encoder. |

## 8. Configuration reference

All fields are optional. They're read once, when the editor mounts.

| Field         | Values                                                                                   | Default                         |
| ------------- | ---------------------------------------------------------------------------------------- | ------------------------------- |
| `type`        | `'reel'` (short, cut on the beat) or `'long'` (keeps the story)                          | `'reel'`                        |
| `aspect`      | `'auto'`, `'9:16'`, `'16:9'`, `'1:1'`, `'4:5'`                                           | `'auto'` (follows the clips)    |
| `lengthSec`   | `15`, `30`, `60` (reels)                                                                 | `30`                            |
| `style`       | `'action'`, `'people'`, `'scenic'`                                                       | `'action'`                      |
| `quality`     | `'720p'`, `'1080p'`                                                                      | `'1080p'`                       |
| `frameRate`   | `'auto'`, `30`, `60`                                                                     | `'auto'` (follows the clips)    |
| `theme`       | `'night'`, `'light'`, `'system'`                                                         | `'night'`                       |
| `editingMode` | `'standard'`, or `'advanced'` (adds face checks: slower, larger download)                | `'standard'`                    |
| `assetsUrl`   | where you serve the assets                                                               | `'/stellar/'`                   |
| `fileName`    | the exported file's name, without `.mp4`                                                 | the edit's title                |
| `limits`      | `{ maxFiles, maxFileSizeBytes, maxDurationSec, maxAudioDurationSec, maxAudioSizeBytes }` | 20, 4 GB, 3600 s, 600 s, 100 MB |
| `music`       | up to 10 `AudioInput`s, offered under Your music                                         | none                            |

Third-party software and content included in the package are listed in `THIRD_PARTY_NOTICES.md`.

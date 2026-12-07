# stellar-video-editor

A lightweight video editor toolkit for JavaScript. Early stage — features are being added.

## Install

```bash
npm install stellar-video-editor
```

## Usage

```js
import { VideoEditor } from 'stellar-video-editor';

const editor = new VideoEditor({ width: 1280, height: 720, fps: 30 });
editor.addClip({ src: 'intro.mp4', duration: 5 }).addClip({ src: 'main.mp4', duration: 20 });

console.log(editor.getDuration()); // 25
```

## Development

```bash
npm test
```

## License

MIT

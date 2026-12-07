# Models

| File                               | What                                                                                          | Licence    | Size    |
| ---------------------------------- | --------------------------------------------------------------------------------------------- | ---------- | ------- |
| `face_landmarker.task`             | MediaPipe Face Landmarker v1, float16: face detector + 478 landmarks + 52 blendshapes (smile) | Apache-2.0 | 3.76 MB |
| `vision_wasm_module_internal.js`   | MediaPipe Tasks Vision loader (from `@mediapipe/tasks-vision`, copied by `yarn assets`)       | Apache-2.0 | 0.34 MB |
| `vision_wasm_module_internal.wasm` | MediaPipe Tasks Vision runtime (from `@mediapipe/tasks-vision`, copied by `yarn assets`)      | Apache-2.0 | 14.7 MB |

- Model source: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task` (model card: "MediaPipe Face Mesh V2" and "Blendshape V2").
- Model SHA-256: `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`.
- The host serves these files with the editor's other assets (`<assetsUrl>models/`). They are downloaded only in Advanced mode, the first time a video is checked for faces, and never from a CDN.
- The two MediaPipe runtime files are not in git: `yarn assets` copies them from `node_modules` (the build runs it).

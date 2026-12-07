# Models

| File                   | What                                                                                          | Licence    | Size    |
| ---------------------- | --------------------------------------------------------------------------------------------- | ---------- | ------- |
| `face_landmarker.task` | MediaPipe Face Landmarker v1, float16: face detector + 478 landmarks + 52 blendshapes (smile) | Apache-2.0 | 3.76 MB |

- Source: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task` (Google's MediaPipe model page; model card: "MediaPipe Face Mesh V2" and "Blendshape V2").
- SHA-256: `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`. `yarn models` fetches it again and checks this.
- Served by the app from its own origin (bundled by Vite as a file); the app never downloads it from Google.

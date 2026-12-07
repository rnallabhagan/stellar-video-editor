import type {
  Category,
  FaceLandmarkerResult,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import type { FaceFinder } from './faceFinder';
import type { FoundFace } from './faceMeasure';
import {
  cropTile,
  cutByTile,
  faceFromTile,
  faceTiles,
  mergeFaces,
} from './faceTiles';
import type { GreyImage } from './uprightImage';

/**
 * Where MediaPipe's files are: served by the host with the editor's other
 * assets (`<assetsUrl>models/`), never from a CDN.
 */
export type FaceAssets = {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
  modelAssetPath: string;
};

/** The face files under the host's assets URL. */
export function faceAssetsAt(assetsUrl: string): FaceAssets {
  const base = new URL(
    'models/',
    new URL(
      assetsUrl.endsWith('/') ? assetsUrl : `${assetsUrl}/`,
      typeof location === 'undefined' ? undefined : location.href,
    ),
  ).href;
  return {
    wasmLoaderPath: `${base}vision_wasm_module_internal.js`,
    wasmBinaryPath: `${base}vision_wasm_module_internal.wasm`,
    modelAssetPath: `${base}face_landmarker.task`,
  };
}

/** More faces than this in one frame are not counted (each costs time). */
export const MAX_FACES = 10;

/**
 * The landmarks span the face from cheek to cheek; face detectors' boxes
 * (ML Kit, Vision) are wider. Measured against Apple Vision (the iOS
 * detector) on the same frames, 5 faces of 10–28 % of the width: Vision's
 * box is 1.18–1.22× as wide, as tall (0.97–1.02×), same centre (±0.003).
 * Widening by this keeps the 10 % rule and the face areas comparable with
 * the phones.
 */
export const DETECTOR_WIDTH_RATIO = 1.2;

/**
 * Faces with MediaPipe's Face Landmarker (Apache-2.0), on the CPU (no GPU
 * context needed in a worker). One model gives the face, its landmarks (the
 * box is their extent) and blendshapes (the smile).
 *
 * Worker only: in a module worker MediaPipe import()s its ES-module loader;
 * on a page it would need the classic build (another 14.7 MB file), and
 * every browser we support analyses in a worker anyway. Workers must be
 * built as ES modules (Vite `worker.format: 'es'`).
 */
export async function createMediaPipeFaceFinder(
  assets: FaceAssets,
): Promise<FaceFinder> {
  if (typeof document !== 'undefined') {
    throw new Error('Face detection runs in the analysis worker only.');
  }
  // Loaded on first use: Standard mode never downloads MediaPipe.
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const landmarker = await FaceLandmarker.createFromOptions(
    {
      wasmLoaderPath: assets.wasmLoaderPath,
      wasmBinaryPath: assets.wasmBinaryPath,
    },
    {
      baseOptions: { modelAssetPath: assets.modelAssetPath, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: MAX_FACES,
      outputFaceBlendshapes: true,
    },
  );
  const detect = (image: GreyImage): FoundFace[] =>
    facesOf(
      landmarker.detect(new ImageData(image.rgba, image.width, image.height)),
    );
  return {
    // The whole picture, then square pieces of it for the smaller faces.
    find(image) {
      const faces = detect(image);
      for (const tile of faceTiles(image.width, image.height)) {
        for (const face of detect(cropTile(image, tile))) {
          if (!cutByTile(face, tile, image)) {
            faces.push(faceFromTile(face, tile, image));
          }
        }
      }
      return mergeFaces(faces).map(asDetectorBox);
    },
    close() {
      landmarker.close();
    },
  };
}

/** The landmarker's result as boxes with a smile score, 0–1 of the image. */
export function facesOf(result: FaceLandmarkerResult): FoundFace[] {
  return result.faceLandmarks.map((points, i) => ({
    ...boxOf(points),
    smile: smileOf(result.faceBlendshapes[i]?.categories ?? []),
  }));
}

function boxOf(
  points: readonly NormalizedLandmark[],
): Omit<FoundFace, 'smile'> {
  if (points.length === 0) return { left: 0, top: 0, width: 0, height: 0 };
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** The landmark box widened to a face detector's box (same centre). */
export function asDetectorBox(face: FoundFace): FoundFace {
  const width = face.width * DETECTOR_WIDTH_RATIO;
  return { ...face, left: face.left - (width - face.width) / 2, width };
}

/**
 * Smile 0–1: the mean of the two mouth-corner smile blendshapes. null when
 * the model gave no blendshapes for this face.
 */
export function smileOf(categories: readonly Category[]): number | null {
  const score = (name: string): number | undefined =>
    categories.find(c => c.categoryName === name)?.score;
  const left = score('mouthSmileLeft');
  const right = score('mouthSmileRight');
  if (left === undefined || right === undefined) return null;
  return Math.min(1, Math.max(0, (left + right) / 2));
}

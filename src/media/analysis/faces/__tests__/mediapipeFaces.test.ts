import type { Category, FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import {
  DETECTOR_WIDTH_RATIO,
  asDetectorBox,
  createMediaPipeFaceFinder,
  faceAssetsAt,
  facesOf,
  smileOf,
} from '../mediapipeFaces';

const category = (categoryName: string, score: number): Category => ({
  categoryName,
  score,
  index: 0,
  displayName: '',
});

const point = (x: number, y: number) => ({ x, y, z: 0, visibility: 0 });

describe('MediaPipe results → found faces', () => {
  it('box = the extent of the landmarks; smile from the blendshapes', () => {
    const result: FaceLandmarkerResult = {
      faceLandmarks: [
        [point(0.3, 0.2), point(0.5, 0.6), point(0.4, 0.1)],
        [point(0.7, 0.7), point(0.8, 0.9)],
      ],
      faceBlendshapes: [
        {
          categories: [
            category('mouthSmileLeft', 0.8),
            category('mouthSmileRight', 0.6),
          ],
          headIndex: 0,
          headName: '',
        },
      ],
      facialTransformationMatrixes: [],
    };
    const faces = facesOf(result);
    expect(faces).toHaveLength(2);
    expect(faces[0].left).toBeCloseTo(0.3, 10);
    expect(faces[0].top).toBeCloseTo(0.1, 10);
    expect(faces[0].width).toBeCloseTo(0.2, 10);
    expect(faces[0].height).toBeCloseTo(0.5, 10);
    expect(faces[0].smile).toBeCloseTo(0.7, 10);
    // No blendshapes for the second face: smile unknown.
    expect(faces[1].smile).toBeNull();
  });

  it('smile is null without both mouth-corner scores, else clamped 0–1', () => {
    expect(smileOf([])).toBeNull();
    expect(smileOf([category('mouthSmileLeft', 0.9)])).toBeNull();
    expect(
      smileOf([
        category('mouthSmileLeft', 1.2),
        category('mouthSmileRight', 1.0),
      ]),
    ).toBe(1);
  });

  it('widens the landmark box to a detector’s box, same centre and height', () => {
    expect(DETECTOR_WIDTH_RATIO).toBe(1.2);
    const box = asDetectorBox({
      left: 0.4,
      top: 0.2,
      width: 0.1,
      height: 0.3,
      smile: 0.5,
    });
    expect(box.width).toBeCloseTo(0.12, 10);
    expect(box.left + box.width / 2).toBeCloseTo(0.45, 10);
    expect([box.top, box.height, box.smile]).toEqual([0.2, 0.3, 0.5]);
  });

  it('refuses to run on a page (needs the analysis worker)', async () => {
    vi.stubGlobal('document', {});
    try {
      await expect(
        createMediaPipeFaceFinder({
          wasmLoaderPath: 'l.js',
          wasmBinaryPath: 'l.wasm',
          modelAssetPath: 'm.task',
        }),
      ).rejects.toThrow('analysis worker');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('finds the face files under the host’s assets URL', () => {
    expect(faceAssetsAt('https://cdn.test/stellar')).toEqual({
      wasmLoaderPath:
        'https://cdn.test/stellar/models/vision_wasm_module_internal.js',
      wasmBinaryPath:
        'https://cdn.test/stellar/models/vision_wasm_module_internal.wasm',
      modelAssetPath: 'https://cdn.test/stellar/models/face_landmarker.task',
    });
  });
});

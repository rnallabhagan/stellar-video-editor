import type { FoundFace } from './faceMeasure';
import type { GreyImage } from './uprightImage';

/**
 * Finds faces in an upright picture (↔ ML Kit's FaceDetector on Android,
 * Vision on iOS). Throws when detection fails; the analyzer then drops the
 * clip's face checks, as the phones do.
 */
export interface FaceFinder {
  find(image: GreyImage): FoundFace[];
  close(): void;
}

/** Makes the (slow to load) finder; called once and kept for later clips. */
export type FaceFinderFactory = () => Promise<FaceFinder>;

/**
 * Keeps one finder per thread, made on first use (loading the model takes
 * a moment). A failed load isn't kept, so the next clip tries again.
 */
export function sharedFaceFinder(make: FaceFinderFactory): FaceFinderFactory {
  let pending: Promise<FaceFinder> | null = null;
  return () => {
    pending ??= make().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}

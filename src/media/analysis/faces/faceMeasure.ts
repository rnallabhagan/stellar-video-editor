/**
 * One face a detector found, in the **upright** frame, all 0–1 of its
 * width / height (y from the top).
 */
export type FoundFace = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** 0–1 smile score, or null when this face gave none. */
  readonly smile: number | null;
};

/** What one frame's faces look like (raw; scoring happens in stellar-core). */
export type FaceMeasurement = {
  readonly count: number;
  /** Largest face's box area ÷ frame area, 0–1. */
  readonly largestArea: number;
  /** Highest smile score, 0–1, or −1 if no face / unknown. */
  readonly maxSmile: number;
  /** Centre of the largest face, 0–1 of the upright frame; −1 if none. */
  readonly largestX: number;
  readonly largestY: number;
};

/**
 * Faces narrower than this share of the frame width are ignored (crowds,
 * posters): ML Kit's `setMinFaceSize(0.1f)` on Android, the same filter on
 * iOS.
 */
export const MIN_FACE_WIDTH = 0.1;

export const NO_FACES: FaceMeasurement = {
  count: 0,
  largestArea: 0,
  maxSmile: -1,
  largestX: -1,
  largestY: -1,
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * One frame's measurement from the faces found in it (↔ FaceSignals.measure
 * in FaceSignals.kt, `faces()` in Analyzer.swift): count, the largest box's
 * area and centre, and the best smile.
 */
export function measureFaces(faces: readonly FoundFace[]): FaceMeasurement {
  const found = faces.filter(f => f.width >= MIN_FACE_WIDTH);
  if (found.length === 0) return NO_FACES;
  let biggest = found[0];
  for (const face of found) {
    if (face.width * face.height > biggest.width * biggest.height) {
      biggest = face;
    }
  }
  let smile = -1;
  for (const face of found) {
    if (face.smile !== null) smile = Math.max(smile, face.smile);
  }
  return {
    count: found.length,
    largestArea: clamp01(biggest.width * biggest.height),
    maxSmile: smile,
    largestX: clamp01(biggest.left + biggest.width / 2),
    largestY: clamp01(biggest.top + biggest.height / 2),
  };
}

/** Collects per-frame face measurements (↔ FaceTrack in FaceSignals.kt). */
export class FaceTrack {
  readonly times: number[] = [];
  readonly count: number[] = [];
  readonly area: number[] = [];
  readonly smile: number[] = [];
  readonly x: number[] = [];
  readonly y: number[] = [];

  add(timeSec: number, m: FaceMeasurement): void {
    this.times.push(timeSec);
    this.count.push(m.count);
    this.area.push(m.largestArea);
    this.smile.push(m.maxSmile);
    this.x.push(m.largestX);
    this.y.push(m.largestY);
  }
}

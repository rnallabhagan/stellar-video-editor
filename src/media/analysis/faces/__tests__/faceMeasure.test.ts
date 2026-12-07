import {
  FaceTrack,
  MIN_FACE_WIDTH,
  NO_FACES,
  measureFaces,
  type FoundFace,
} from '../faceMeasure';

const face = (
  left: number,
  top: number,
  width: number,
  height: number,
  smile: number | null = null,
): FoundFace => ({ left, top, width, height, smile });

describe('measureFaces (↔ FaceSignals.measure, Analyzer.swift faces())', () => {
  it('no faces: count 0, area 0, smile and centre −1', () => {
    expect(measureFaces([])).toEqual(NO_FACES);
    expect(NO_FACES).toEqual({
      count: 0,
      largestArea: 0,
      maxSmile: -1,
      largestX: -1,
      largestY: -1,
    });
  });

  it('ignores faces narrower than 10 % of the frame (ML Kit minFaceSize)', () => {
    expect(MIN_FACE_WIDTH).toBe(0.1);
    expect(measureFaces([face(0.1, 0.1, 0.09, 0.2, 0.9)])).toEqual(NO_FACES);
    expect(measureFaces([face(0.1, 0.1, 0.1, 0.2)]).count).toBe(1);
  });

  it('counts the faces left and measures the largest box', () => {
    const m = measureFaces([
      face(0.0, 0.0, 0.2, 0.2), // area 0.04
      face(0.5, 0.25, 0.3, 0.5), // area 0.15: the largest
      face(0.1, 0.6, 0.05, 0.1), // too narrow: not counted
    ]);
    expect(m.count).toBe(2);
    expect(m.largestArea).toBeCloseTo(0.15, 10);
    expect(m.largestX).toBeCloseTo(0.65, 10);
    expect(m.largestY).toBeCloseTo(0.5, 10);
  });

  it('smile: the highest over the counted faces; faces without one are skipped', () => {
    expect(
      measureFaces([face(0, 0, 0.2, 0.2, 0.3), face(0.5, 0, 0.2, 0.2, 0.8)])
        .maxSmile,
    ).toBe(0.8);
    expect(
      measureFaces([face(0, 0, 0.2, 0.2, null), face(0.5, 0, 0.2, 0.2, 0.4)])
        .maxSmile,
    ).toBe(0.4);
    expect(measureFaces([face(0, 0, 0.2, 0.2, null)]).maxSmile).toBe(-1);
    // A narrow face's smile doesn't count either (it was never "found").
    expect(
      measureFaces([face(0, 0, 0.2, 0.2, 0.1), face(0.5, 0, 0.05, 0.1, 0.9)])
        .maxSmile,
    ).toBe(0.1);
  });

  it('clamps area and centre to 0–1 (boxes can reach past the frame)', () => {
    const m = measureFaces([face(-0.3, 0.6, 1.4, 0.9)]);
    expect(m.largestArea).toBe(1);
    expect(m.largestX).toBeCloseTo(0.4, 10);
    expect(m.largestY).toBe(1);
  });
});

describe('FaceTrack', () => {
  it('collects one entry per check, in order', () => {
    const track = new FaceTrack();
    track.add(0, NO_FACES);
    track.add(1.5, measureFaces([face(0.4, 0.2, 0.2, 0.4, 0.7)]));
    expect(track.times).toEqual([0, 1.5]);
    expect(track.count).toEqual([0, 1]);
    expect(track.smile).toEqual([-1, 0.7]);
    expect(track.x[1]).toBeCloseTo(0.5, 10);
    expect(track.y).toEqual([-1, 0.4]);
    expect(track.area[1]).toBeCloseTo(0.08, 10);
  });
});

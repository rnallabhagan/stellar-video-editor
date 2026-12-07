import type { LumaFrame } from '../luma';
import type { FaceFinder } from './faceFinder';
import { FaceTrack, measureFaces } from './faceMeasure';
import { uprightGreyImage } from './uprightImage';

/**
 * A clip's face checks (↔ the face part of the frame loop in Analyzer.kt /
 * Analyzer.swift): at most `faceFps` a second, each at least 0.75 / faceFps
 * after the last (so uneven frame times don't skip a second), on the frame
 * turned upright. If the finder fails once, the clip gets no face checks at
 * all (empty arrays), never a partial track.
 */
export class FaceChecks {
  private readonly track = new FaceTrack();
  private readonly gapSec: number;
  private nextSec = 0;
  private working: boolean;

  constructor(
    private readonly finder: FaceFinder | null,
    faceFps: number,
    private readonly rotation: number,
  ) {
    this.gapSec = 0.75 / Math.max(0.01, faceFps);
    this.working = finder !== null;
  }

  /** Offer a kept frame; it's checked when a check is due. */
  offer(timeSec: number, frame: LumaFrame): void {
    if (!this.finder || !this.working || timeSec < this.nextSec) return;
    this.nextSec = timeSec + this.gapSec;
    try {
      const faces = this.finder.find(uprightGreyImage(frame, this.rotation));
      this.track.add(timeSec, measureFaces(faces));
    } catch {
      this.working = false;
    }
  }

  /** The checks made, or an empty track if the finder failed. */
  result(): FaceTrack {
    return this.working ? this.track : new FaceTrack();
  }
}

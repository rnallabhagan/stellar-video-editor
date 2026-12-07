/**
 * stellar-video-editor
 * Entry point. Features will be added here over time.
 */

export const VERSION = '0.1.0';

export class VideoEditor {
  /**
   * @param {{ width?: number, height?: number, fps?: number }} [options]
   */
  constructor(options = {}) {
    this.width = options.width ?? 1920;
    this.height = options.height ?? 1080;
    this.fps = options.fps ?? 30;
    this.clips = [];
  }

  /**
   * Add a clip to the timeline.
   * @param {{ src: string, start?: number, duration: number }} clip
   * @returns {VideoEditor}
   */
  addClip(clip) {
    if (!clip || typeof clip.src !== 'string') {
      throw new TypeError('clip.src must be a string');
    }
    if (typeof clip.duration !== 'number' || clip.duration <= 0) {
      throw new TypeError('clip.duration must be a positive number');
    }
    this.clips.push({ start: this.getDuration(), ...clip });
    return this;
  }

  /** Total timeline duration in seconds. */
  getDuration() {
    return this.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
  }
}

export default VideoEditor;

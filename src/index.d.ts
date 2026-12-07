export declare const VERSION: string;

export interface VideoEditorOptions {
  width?: number;
  height?: number;
  fps?: number;
}

export interface Clip {
  src: string;
  start?: number;
  duration: number;
}

export declare class VideoEditor {
  width: number;
  height: number;
  fps: number;
  clips: Required<Clip>[];
  constructor(options?: VideoEditorOptions);
  addClip(clip: Clip): this;
  getDuration(): number;
}

export default VideoEditor;

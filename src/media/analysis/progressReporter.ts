import type { AnalyzeProgress } from 'stellar-core/types/media';

/**
 * Combines video and audio progress (decoded side by side): the slower of
 * the two, never going back, at most every [minIntervalMs], plus "done".
 * The same rules as Android ProgressReporter.kt / iOS AudioWindows.swift.
 */
export class ProgressReporter {
  private video = 0;
  private audio = 0;
  private lastEmitMs = -Infinity;
  private lastProgress = 0;

  constructor(
    private readonly uri: string,
    private readonly emit: (event: AnalyzeProgress) => void,
    private readonly minIntervalMs = 100,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  setVideo(fraction: number): void {
    this.video = Math.min(1, Math.max(0, fraction));
    this.maybeEmit();
  }

  setAudio(fraction: number): void {
    this.audio = Math.min(1, Math.max(0, fraction));
    this.maybeEmit();
  }

  done(): void {
    this.emit({ uri: this.uri, progress: 1, stage: 'done' });
  }

  private maybeEmit(): void {
    const now = this.clock();
    if (now - this.lastEmitMs < this.minIntervalMs) return;
    const combined = Math.max(
      Math.min(this.video, this.audio) * 0.99,
      this.lastProgress,
    );
    this.lastEmitMs = now;
    this.lastProgress = combined;
    this.emit({
      uri: this.uri,
      progress: combined,
      stage: this.video <= this.audio ? 'frames' : 'audio',
    });
  }
}

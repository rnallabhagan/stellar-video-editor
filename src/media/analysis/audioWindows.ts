/**
 * Loudness per fixed window (§8): RMS and peak, 0–1. Channels are averaged
 * to mono. The same maths as Android AudioWindows.kt / iOS
 * Core/AudioWindows.swift.
 */
export class AudioWindows {
  readonly times: number[] = [];
  readonly rms: number[] = [];
  readonly peak: number[] = [];
  private readonly windowSize: number;
  private count = 0;
  private sumSquares = 0;
  private windowPeak = 0;

  constructor(
    sampleRate: number,
    private readonly windowSec: number,
    private readonly startSec = 0,
  ) {
    this.windowSize = Math.max(1, Math.round(sampleRate * windowSec));
  }

  /** Interleaved 16-bit samples: L R L R … */
  addPcm16(samples: Int16Array, channels: number): void {
    for (let i = 0; i + channels <= samples.length; i += channels) {
      let mix = 0;
      for (let c = 0; c < channels; c += 1) mix += samples[i + c];
      this.addMono(mix / channels / 32768);
    }
  }

  /** Interleaved float samples, −1…1 (what browsers decode to). */
  addFloat(samples: Float32Array, channels: number): void {
    for (let i = 0; i + channels <= samples.length; i += channels) {
      let mix = 0;
      for (let c = 0; c < channels; c += 1) mix += samples[i + c];
      this.addMono(mix / channels);
    }
  }

  /** Closes the last window if it holds at least a quarter window. */
  finish(): void {
    if (this.count >= this.windowSize / 4 && this.count > 0) this.closeWindow();
  }

  private addMono(v: number): void {
    this.sumSquares += v * v;
    this.windowPeak = Math.max(this.windowPeak, Math.abs(v));
    this.count += 1;
    if (this.count === this.windowSize) this.closeWindow();
  }

  private closeWindow(): void {
    this.times.push(this.startSec + this.times.length * this.windowSec);
    this.rms.push(
      Math.min(1, Math.max(0, Math.sqrt(this.sumSquares / this.count))),
    );
    this.peak.push(Math.min(1, Math.max(0, this.windowPeak)));
    this.count = 0;
    this.sumSquares = 0;
    this.windowPeak = 0;
  }
}

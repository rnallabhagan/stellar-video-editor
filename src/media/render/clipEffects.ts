import type { TimelineClip } from 'stellar-core/types/timeline';

/*
 * Clip effects on the edit's clock: a port of the phone's maths (Android
 * render/ClipEffects.kt, iOS Core/ClipEffects.swift), so the web draws the
 * same zoom punch, grain, light leak, glow and RGB split. Freeze frame is
 * timing (render/plan.ts).
 */

export const PUNCH_ZOOM = 0.18;
export const SPLIT_MAX = 0.012;

/** What the shader draws at one time (all 0 = nothing). */
export type EffectParams = {
  zoom: number;
  grain: number;
  leak: number;
  leakX: number;
  glow: number;
  split: number;
};

export const NO_EFFECTS: EffectParams = {
  zoom: 1,
  grain: 0,
  leak: 0,
  leakX: 0,
  glow: 0,
  split: 0,
};

const ease = (p: number): number => p * p * (3 - 2 * p);

/** Fast in (first 15 %), slow back out. */
export const punch = (p: number): number =>
  p < 0.15 ? ease(p / 0.15) : 1 - ease((p - 0.15) / 0.85);

/** Full in the middle, a short fade at each end. */
export const held = (p: number): number =>
  Math.min(1, Math.max(0, Math.min(p / 0.1, (1 - p) / 0.1)));

/**
 * The effects of [clip] at [offsetSec] edit seconds after the clip starts
 * on the edit ([clipEditSec] long).
 */
export function effectsAt(
  clip: TimelineClip,
  offsetSec: number,
  clipEditSec: number,
): EffectParams {
  const p = { ...NO_EFFECTS };
  for (const e of clip.effects ?? []) {
    if (e.type === 'freeze') continue;
    const start = e.startSec ?? 0;
    const end = Math.min(clipEditSec, start + (e.durationSec ?? 0));
    if (end <= start || offsetSec < start || offsetSec >= end) continue;
    const q = (offsetSec - start) / (end - start);
    const s = e.strength;
    switch (e.type) {
      case 'zoomPunch':
        p.zoom *= 1 + PUNCH_ZOOM * s * punch(q);
        break;
      case 'grain':
        p.grain = s * held(q);
        break;
      case 'lightLeak':
        p.leak = s * Math.sin(Math.PI * q);
        p.leakX = -0.3 + 1.6 * q;
        break;
      case 'glow':
        p.glow = s * held(q);
        break;
      case 'rgbSplit':
        p.split = SPLIT_MAX * s * punch(q);
        break;
    }
  }
  return p;
}

/** The grain pattern for a frame: changes 30 times a second (VignetteSharpen.grainSeed). */
export const grainSeed = (timeUs: number): number =>
  Math.floor(timeUs / 33_333) % 3000;

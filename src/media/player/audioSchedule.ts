import { gainAt, type AudioPiece, type GainPoint } from '../render/audioPlan';

/** Where a decoded buffer is heard: Web Audio `start(when, offset, duration)`. */
export type Slice = { when: number; offset: number; duration: number };

/**
 * The part of one decoded buffer (source [timestamp, +duration)) that is
 * heard, for playback that started at edit second [fromSec] heard at
 * context time [startCtx]: inside the piece, not before the start point.
 * A buffer that comes too late skips what's already past [nowCtx]. AAC
 * priming (buffers before 0 s) falls outside the piece by itself.
 */
export function sliceFor(
  buffer: { timestamp: number; duration: number },
  piece: Pick<AudioPiece, 'fromSec' | 'toSec' | 'atSec'>,
  fromSec: number,
  startCtx: number,
  nowCtx: number,
): Slice | null {
  const lo = Math.max(
    buffer.timestamp,
    piece.fromSec,
    piece.fromSec + (fromSec - piece.atSec),
  );
  const hi = Math.min(buffer.timestamp + buffer.duration, piece.toSec);
  if (hi <= lo) return null;
  let when = startCtx + (piece.atSec + (lo - piece.fromSec) - fromSec);
  let offset = lo - buffer.timestamp;
  let duration = hi - lo;
  if (when < nowCtx) {
    const late = nowCtx - when;
    when = nowCtx;
    offset += late;
    duration -= late;
    if (duration <= 0) return null;
  }
  return { when, offset, duration };
}

/** One gain automation step, in edit seconds. */
export type GainStep = { kind: 'set' | 'ramp'; sec: number; gain: number };

/**
 * A piece's gain curve from edit second [fromSec] on: its level then, and
 * a linear ramp to each later point (Web Audio `setValueAtTime` /
 * `linearRampToValueAtTime`).
 */
export function automationFor(
  curve: readonly GainPoint[],
  fromSec: number,
): GainStep[] {
  const steps: GainStep[] = [
    { kind: 'set', sec: fromSec, gain: gainAt(curve, fromSec) },
  ];
  for (const p of curve) {
    if (p.sec > fromSec) steps.push({ kind: 'ramp', sec: p.sec, gain: p.gain });
  }
  return steps;
}

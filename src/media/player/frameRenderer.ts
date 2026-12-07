import type { VideoSample } from 'mediabunny';
import type { Timeline, TimelineClip } from 'stellar-core/types/timeline';
import { effectsAt, grainSeed } from '../render/clipEffects';
import type { Compositor, DrawFx } from '../render/compositor';
import {
  bakeLut,
  changesColor,
  LUT_SIZE,
  lookKey,
  spatialOf,
} from '../render/lookLut';
import { outputToSource } from '../render/framing';
import {
  brightnessAt,
  editPlan,
  layerSourceUs,
  segmentAt,
  sourceUsAt,
  transitionAt,
  type EditPlan,
  type PlannedTransition,
} from '../render/plan';
import { transitionLookAt } from '../render/transitionLook';
import type { ClipSource } from './clipSource';

/**
 * Draws the edit's frame at any moment (the paused player, scrubbing): the
 * segment showing then, its source frame (frame-exact: the one whose time
 * span holds that moment), framed like the phone, the end fade applied.
 */
export type FrameRenderer = {
  readonly plan: EditPlan;
  /** Draws the frame at edit second [sec]. */
  showAt: (sec: number) => Promise<void>;
};

export function createFrameRenderer(
  timeline: Timeline,
  compositor: Compositor,
  size: { width: number; height: number },
  sourceFor: (uri: string) => Promise<ClipSource>,
  /**
   * Clip [clipIndex]'s frame at source second [sec]; default a random
   * access `frameAt` (scrubbing). The export passes forward readers.
   */
  frameOf: (clipIndex: number, sec: number) => Promise<VideoSample | null> = (
    clipIndex,
    sec,
  ) => sourceFor(timeline.clips[clipIndex].uri).then(s => s.frameAt(sec)),
): FrameRenderer {
  const plan = editPlan(timeline);
  return {
    plan,
    async showAt(sec) {
      const timeUs = Math.min(
        Math.max(0, Math.round(sec * 1e6)),
        Math.max(0, plan.totalUs - 1),
      );
      const during = transitionAt(plan, timeUs);
      if (during) {
        const { transition: tr, progress } = during;
        const [a, b] = await Promise.all(
          (['a', 'b'] as const).map(async layer => {
            const index = layer === 'a' ? tr.aClip : tr.bClip;
            const clip = timeline.clips[index];
            return frameOf(
              index,
              layerSourceUs(plan, tr, layer, timeUs, sourceUsOf(clip)) / 1e6,
            );
          }),
        );
        if (a && b) {
          try {
            drawTransition(
              compositor,
              timeline,
              plan,
              tr,
              progress,
              a,
              b,
              size,
              timeUs,
            );
          } finally {
            a.close();
            b.close();
          }
          return;
        }
        a?.close();
        b?.close();
      }
      const seg = segmentAt(plan.top, timeUs);
      const clip = seg ? timeline.clips[seg.clipIndex] : undefined;
      if (!seg || !clip) {
        compositor.clear();
        return;
      }
      const sample = await frameOf(
        seg.clipIndex,
        sourceUsAt(seg, plan.timings[seg.clipIndex], timeUs) / 1e6,
      );
      if (!sample) {
        compositor.clear();
        return;
      }
      try {
        drawClipFrame(
          compositor,
          sample,
          clip,
          size,
          brightnessAt(plan, timeUs),
          fxAt(plan, seg.clipIndex, clip, timeUs),
        );
      } finally {
        sample.close();
      }
    },
  };
}

const luts = new Map<string, Uint8Array>();

/**
 * The clip's look and effects at edit µs [timeUs]. LUTs are baked once per
 * look (a few ms) and kept; a session has only a handful.
 */
export function fxAt(
  plan: EditPlan,
  clipIndex: number,
  clip: TimelineClip,
  timeUs: number,
): DrawFx {
  let lut: DrawFx['lut'] = null;
  if (changesColor(clip)) {
    const key = lookKey(clip);
    let data = luts.get(key);
    if (!data) {
      data = bakeLut(clip);
      if (luts.size > 32) luts.clear();
      luts.set(key, data);
    }
    lut = { key, data, size: LUT_SIZE };
  }
  const startUs = (plan.clipStartMs[clipIndex] ?? 0) * 1000;
  return {
    lut,
    ...spatialOf(clip),
    effects: effectsAt(
      clip,
      (timeUs - startUs) / 1e6,
      (plan.timings[clipIndex]?.editMs ?? 0) / 1000,
    ),
    seed: grainSeed(timeUs),
  };
}

/** A clip's file length in µs, when known (handles stop there). */
export const sourceUsOf = (clip: TimelineClip): number | undefined =>
  clip.sourceDurationSec !== undefined
    ? Math.round(clip.sourceDurationSec * 1e6)
    : undefined;

/**
 * A transition's moment: clip A's and B's frames each drawn into a layer
 * (framed, with look and effects), then mixed as the phone draws it.
 */
export function drawTransition(
  compositor: Compositor,
  timeline: Timeline,
  plan: EditPlan,
  tr: PlannedTransition,
  progress: number,
  a: VideoSample,
  b: VideoSample,
  size: { width: number; height: number },
  timeUs: number,
): void {
  (
    [
      [a, tr.aClip],
      [b, tr.bClip],
    ] as const
  ).forEach(([sample, i], layer) => {
    const clip = timeline.clips[i];
    const frame = sample.toVideoFrame();
    try {
      compositor.drawLayer(
        layer as 0 | 1,
        frame,
        toSourceOf(sample, clip, size),
        fxAt(plan, i, clip, timeUs),
      );
    } finally {
      frame.close();
    }
  });
  compositor.mixLayers(
    transitionLookAt(tr.type, progress),
    brightnessAt(plan, timeUs),
  );
}

/** Where each output point samples the sample's frame (the clip's framing). */
function toSourceOf(
  sample: VideoSample,
  clip: TimelineClip,
  size: { width: number; height: number },
) {
  return outputToSource(
    {
      frameWidth: sample.squarePixelWidth,
      frameHeight: sample.squarePixelHeight,
      fileRotation: sample.rotation,
      turn: clip.rotation,
      flipH: clip.flipH,
      flipV: clip.flipV,
      crop: clip.crop,
      fill: clip.fit === 'fill',
      focus: clip.focus,
    },
    size.width,
    size.height,
  );
}

/**
 * Draws one clip's decoded frame, framed like the phone. The decoder's
 * picture is the stored one; turning it upright is the framing's job (as
 * on the phone), from the sample's rotation. The sample stays open.
 */
export function drawClipFrame(
  compositor: Compositor,
  sample: VideoSample,
  clip: TimelineClip,
  size: { width: number; height: number },
  brightness: number,
  fx?: DrawFx,
): void {
  const frame = sample.toVideoFrame();
  try {
    compositor.draw(frame, toSourceOf(sample, clip, size), brightness, fx);
  } finally {
    frame.close();
  }
}

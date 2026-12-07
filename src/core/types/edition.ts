import type { RampPoint, TransitionAlign } from './timeline';

/**
 * Editions (CLAUDE.md §1 "Editions"):
 * - `store`: the core editor, sold and shipped. No add-on code at all.
 * - `store-advanced`: core + the advanced add-on (modules/stellar-advanced),
 *   for a client who has done their own patent check; their branding.
 * - `internal`: core + the add-on, the owner's own tool.
 *
 * The add-on plugs in only through `AdvancedPlugin`: the core asks for a
 * hook and shows its entry point only when the hook is there. The core
 * must build, run and pass its tests with the add-on folder deleted.
 */
export type Edition = 'store' | 'store-advanced' | 'internal';

/** A ready-made speed shape for the Speed ramp screen (add-on only). */
export type RampPreset = { id: string; label: string; points: RampPoint[] };

/**
 * Speed ramp helpers (Phase 14). Presets and snapping speed changes to the
 * music are patent-risk (§16 rule 12, owner 2026-11-23), so only the add-on
 * has them; the core draws ramps by hand.
 */
export type SpeedPlugin = {
  presets: RampPreset[];
  /**
   * The ramp with its inner points moved so the speed changes land on
   * beats of the edit. [spanSec] = the clip's source span, [beatSec] = one
   * beat; the clip starts on a beat.
   */
  snapToBeats: (
    points: readonly RampPoint[],
    spanSec: number,
    beatSec: number,
  ) => RampPoint[];
};

/**
 * Transition placement on the beat (owner's Transition design, 2026-11-24).
 * Beat-timed transitions are patent-risk (§16 rule 12), so the "Centre on
 * the beat" switch is the add-on's; the core always centres.
 */
export type TransitionPlugin = {
  /** The alignment for the switch: on = centred (undefined), off = ends on the beat. */
  alignFor: (centred: boolean) => TransitionAlign | undefined;
};

/** What the advanced add-on registers with the core. Every hook is optional. */
export type AdvancedPlugin = {
  /** Ids of the add-on's features, each with the add-on's own prefix. */
  featureIds: string[];
  speed?: SpeedPlugin;
  transitions?: TransitionPlugin;
};

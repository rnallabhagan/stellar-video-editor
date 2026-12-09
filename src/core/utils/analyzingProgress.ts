/** One step of the analysing checklist. */
export type StepState = 'done' | 'current' | 'pending';

/**
 * Overall 0–1 progress over all clips, weighted by clip length (a 2 min
 * clip takes ~10× longer than a 12 s one). [fractions] is each clip's own
 * 0–1 (several are read at once). Unknown/zero lengths count as 1 s.
 */
export function overallProgress(
  durationsSec: readonly number[],
  fractions: readonly number[],
): number {
  const w = durationsSec.map(d => (d > 0 ? d : 1));
  const total = w.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  const got = w.reduce(
    (sum, wi, i) => sum + wi * clamp01(fractions[i] ?? 0),
    0,
  );
  return clamp01(got / total);
}

/** Seconds left, extrapolated from the speed so far; null while too early to tell. */
export function etaSeconds(elapsedMs: number, progress: number): number | null {
  if (progress < 0.05 || elapsedMs < 1500) return null;
  if (progress >= 1) return 0;
  return ((elapsedMs / progress) * (1 - progress)) / 1000;
}

/**
 * The five checklist steps. Analysis runs all signals together, so
 * the first four steps advance with analysis progress; "Cutting to the
 * beat" is current once analysis is done (engine + save).
 */
export function stepStates(analysisProgress: number): StepState[] {
  const p = clamp01(analysisProgress);
  const analysisSteps: StepState[] = [0, 1, 2, 3].map(i => {
    if (p >= (i + 1) / 4) return 'done';
    if (p >= i / 4) return 'current';
    return 'pending';
  });
  return [...analysisSteps, p >= 1 ? 'current' : 'pending'];
}

type Span = { startSec: number; endSec: number };

/** For each window, whether it overlaps a picked clip (amber bar). */
export function pickedMask(
  windows: readonly Span[],
  picked: readonly { inSec: number; outSec: number }[],
): boolean[] {
  return windows.map(w =>
    picked.some(c => c.inSec < w.endSec && c.outSec > w.startSec),
  );
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

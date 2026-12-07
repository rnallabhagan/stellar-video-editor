import type { ReactElement } from 'react';
import type { Aspect } from 'stellar-core/types/timeline';

/** Outline of each shape on a 20 × 20 grid. */
const BOXES: Record<Aspect, { w: number; h: number }> = {
  '9:16': { w: 9, h: 15 },
  '1:1': { w: 13, h: 13 },
  '16:9': { w: 16, h: 10 },
  '4:5': { w: 12, h: 15 },
};

/** The video's shape as a small outline (Size choices, the settings chip). */
export function AspectIcon({
  aspect,
  size = 16,
}: {
  aspect: Aspect;
  size?: number;
}): ReactElement {
  const { w, h } = BOXES[aspect];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      aria-hidden="true"
      focusable="false"
    >
      <rect x={(20 - w) / 2} y={(20 - h) / 2} width={w} height={h} rx={2} />
    </svg>
  );
}

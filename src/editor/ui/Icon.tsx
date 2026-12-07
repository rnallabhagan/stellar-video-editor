import type { ReactElement } from 'react';

/**
 * 2px-stroke line icons on a 24×24 grid, the same drawings as the phone
 * (apps/mobile/src/components/Icon.tsx; gear, pencil, copy follow Feather,
 * MIT). They take the text color (`currentColor`), so CSS decides the
 * color. Decorative: the button or link around an icon carries its label.
 */
export type IconName =
  | 'sparkle'
  | 'settings'
  | 'lock'
  | 'plus'
  | 'zoom'
  | 'arrow'
  | 'close'
  | 'alert'
  | 'sun'
  | 'moon'
  | 'more'
  | 'external'
  | 'pencil'
  | 'copy'
  | 'trash'
  | 'motion'
  | 'wave'
  | 'face'
  | 'aperture'
  | 'mountain'
  | 'swap'
  | 'check'
  | 'chevron'
  | 'grip'
  | 'clock'
  | 'play'
  | 'pause'
  | 'undo'
  | 'redo'
  | 'volume'
  | 'mute'
  | 'music'
  | 'film'
  | 'text'
  | 'fullscreen'
  | 'magnet'
  | 'minus'
  | 'down'
  | 'split'
  | 'trim'
  | 'gauge'
  | 'pulse'
  | 'filter'
  | 'image'
  | 'film2'
  | 'frames'
  | 'quality'
  | 'save'
  | 'back'
  | 'transition';

const GEAR =
  'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68 1.65 1.65 0 0 0 10 3.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z';

const PATHS: Record<IconName, ReactElement> = {
  sparkle: (
    <path
      d="M12 2.5c.6 4.9 2.6 6.9 7.5 7.5-4.9.6-6.9 2.6-7.5 7.5-.6-4.9-2.6-6.9-7.5-7.5 4.9-.6 6.9-2.6 7.5-7.5z"
      strokeWidth={1.75}
    />
  ),
  settings: (
    <>
      <circle cx={12} cy={12} r={3} />
      <path d={GEAR} />
    </>
  ),
  lock: (
    <>
      <path d="M6 11h12v10H6z" />
      <path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  alert: (
    <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />
  ),
  sun: (
    <>
      <circle cx={12} cy={12} r={4} />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  more: (
    <>
      <circle cx={5} cy={12} r={1.2} fill="currentColor" />
      <circle cx={12} cy={12} r={1.2} fill="currentColor" />
      <circle cx={19} cy={12} r={1.2} fill="currentColor" />
    </>
  ),
  external: (
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
  ),
  pencil: <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />,
  copy: (
    <>
      <rect x={9} y={9} width={13} height={13} rx={2} />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  chevron: <path d="M9 6l6 6-6 6" />,
  /** Drag handle: two bars (as on the phone). */
  grip: <path d="M9 6v12M15 6v12" />,
  clock: (
    <>
      <circle cx={12} cy={12} r={9} />
      <path d="M12 7v5l3 2" />
    </>
  ),
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />,
  pause: <path d="M8 5.5v13M16 5.5v13" strokeWidth={3} />,
  undo: <path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  volume: (
    <path d="M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  ),
  mute: <path d="M11 5L6 9H3v6h3l5 4zM16 9l6 6M22 9l-6 6" />,
  music: (
    <>
      <path d="M9 18V5l12-2v13" />
      <circle cx={6} cy={18} r={3} />
      <circle cx={18} cy={16} r={3} />
    </>
  ),
  film: (
    <path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
  ),
  text: <path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6" />,
  /** Full screen: four corners. */
  fullscreen: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  /** Cut on the beat (as on the phone's Snap chip). */
  magnet: (
    <path d="M6 4v8a6 6 0 0 0 12 0V4M6 8h4M14 8h4M10 4v8a2 2 0 0 0 4 0V4" />
  ),
  minus: <path d="M5 12h14" />,
  /** Fit & zoom: a magnifier. */
  zoom: <path d="M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15.5 15.5L21 21" />,
  down: <path d="M6 9l6 6 6-6" />,
  /** Split: two parts with the cut between them. */
  split: <path d="M3 6h6v12H3zM15 6h6v12h-6zM12 3v18" />,
  /** Trim: two cut marks with a span between them (as on the phone). */
  trim: <path d="M8 4v16M16 4v16M4 12h16M5 8l3 4-3 4M19 8l-3 4 3 4" />,
  /** Speed. */
  gauge: <path d="M4.5 17a8.5 8.5 0 1 1 15 0M12 14l3.5-4.5" />,
  /** Best part: a peak in a line of sound. */
  pulse: <path d="M2 12h4l2-5 3 10 3-14 3 12 2-3h3" />,
  filter: (
    <>
      <circle cx={9} cy={10} r={5.5} />
      <circle cx={15} cy={10} r={5.5} />
      <circle cx={12} cy={15} r={5.5} />
    </>
  ),
  /** Effects: a picture with a sparkle. */
  image: (
    <>
      <rect x={3} y={4} width={18} height={16} rx={3} />
      <path d="M3 16l5-5 4 4 3-3 6 6M15.5 8.5h.01" />
    </>
  ),
  /** Export / save (as on the phone). */
  save: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  back: <path d="M15 6l-6 6 6 6" />,
  /** A transition between two clips (the timeline's cut marks). */
  transition: <path d="M4 8h6v8H4zM14 8h6v8h-6zM10 12h4" />,
  /** Add clips: a film frame. */
  film2: <path d="M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4" />,
  /** Video settings: frame rate (frames one behind another), quality. */
  frames: (
    <path d="M5 15V6a1 1 0 0 1 1-1h10M9 9h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z" />
  ),
  quality: (
    <path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 10V8h2M17 10V8h-2M7 14v2h2M17 14v2h-2" />
  ),
  /** Reason chips (Best parts): movement, a sound peak, faces, sharp, scenic. */
  motion: <path d="M4 8h9M4 12h6M4 16h9M17 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0" />,
  wave: <path d="M3 12h3l2-5 3 10 3-12 3 9 2-2h2" />,
  face: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M9 10h.01M15 10h.01M9 15c1.5 1.3 4.5 1.3 6 0" />
    </>
  ),
  aperture: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4l3 8M20 12l-8 3M12 20l-3-8M4 12l8-3" />
    </>
  ),
  mountain: <path d="M3 19l6-9 4 6 3-4 5 7z" />,
  /** Try another part: two arrows swapping. */
  swap: <path d="M7 7h12l-3-3M17 17H5l3 3" />,
  trash: (
    <path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  ),
};

interface IconProps {
  name: IconName;
  /** Width and height in px (default 22, as on the phone). */
  size?: number;
  className?: string;
}

export function Icon({ name, size = 22, className }: IconProps): ReactElement {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

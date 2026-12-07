import type { ReactElement } from 'react';
import { formatDuration } from 'stellar-core/utils/format';
import { placeholderBackground } from './placeholderArt';
import styles from './Thumbnail.module.css';

interface ThumbnailProps {
  /** Picks the stand-in art when there's no image. */
  id: string;
  src?: string;
  durationSec?: number;
  /** Where the length badge sits (bottom-left on tiles, top-right on the hero). */
  badge?: 'bottom-left' | 'top-right';
  className?: string;
}

/** A still from an edit (decorative: the link around it names the edit). */
export function Thumbnail({
  id,
  src,
  durationSec,
  badge = 'bottom-left',
  className,
}: ThumbnailProps): ReactElement {
  return (
    <div
      className={className ? `${styles.frame} ${className}` : styles.frame}
      style={src ? undefined : { background: placeholderBackground(id) }}
    >
      {src ? (
        <img className={styles.image} src={src} alt="" loading="lazy" />
      ) : null}
      {durationSec === undefined ? null : (
        <span className={`${styles.badge} ${styles[badge]}`}>
          {formatDuration(durationSec)}
        </span>
      )}
    </div>
  );
}

import type { CSSProperties, ReactElement } from 'react';
import { aspectRatio } from 'stellar-core/engine/frame';
import type { Aspect, TransitionType } from 'stellar-core/types/timeline';
import type { PreviewFrames } from 'stellar-media-web';
import { strings } from '../../i18n/en';
import { TransitionCanvas } from './TransitionCanvas';
import styles from './TransitionStage.module.css';

const t = strings.edit.transition;

/**
 * The viewer while a cut is open (web design 07): clip A's last frame,
 * the chosen transition between the two clips (Space plays its loop), and
 * clip B's first frame.
 */
export function TransitionStage({
  aspect,
  from,
  aStill,
  bStill,
  frames,
  type,
  durationSec,
  playing,
}: {
  aspect: Aspect;
  from: number;
  aStill: string | null;
  bStill: string | null;
  frames: PreviewFrames | null;
  type: TransitionType;
  durationSec: number;
  playing: boolean;
}): ReactElement {
  const ratio = { '--ratio': aspectRatio(aspect) } as CSSProperties;
  return (
    <div className={styles.stage}>
      <figure className={styles.side} style={ratio}>
        <span className={styles.small}>
          {aStill ? <img src={aStill} alt="" /> : null}
        </span>
        <figcaption>{t.ends(from)}</figcaption>
      </figure>
      <div
        className={styles.big}
        style={ratio}
        role="img"
        aria-label={t.preview(t.names[type])}
      >
        <TransitionCanvas
          className={styles.canvas}
          frames={frames}
          type={type}
          durationSec={durationSec}
          playing={playing}
          fallback={aStill}
        />
      </div>
      <figure className={styles.side} style={ratio}>
        <span className={styles.small}>
          {bStill ? <img src={bStill} alt="" /> : null}
        </span>
        <figcaption>{t.starts(from + 1)}</figcaption>
      </figure>
    </div>
  );
}

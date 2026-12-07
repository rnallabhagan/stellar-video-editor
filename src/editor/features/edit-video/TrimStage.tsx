import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from 'react';
import { aspectRatio } from 'stellar-core/engine/frame';
import type { Aspect } from 'stellar-core/types/timeline';
import { isRemote } from 'stellar-media-web';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import styles from './Viewer.module.css';

/**
 * Trim's picture: the clip's source video in the edit's shape. It shows the
 * frame under a dragged edge while the drag runs (seeks coalesced to one in
 * flight, the newest wins) and plays the selected part on a loop. Its own
 * <video>, so trimming never reloads the edit's player.
 */
/** A still for a remote video, this wide (the stage is small). */
const STILL_WIDTH = 640;
/** While dragging, a still is fetched once the edge pauses this long. */
const STILL_DELAY_MS = 120;

export function TrimStage({
  uri,
  aspect,
  fill,
  focus,
  span,
  scrubSec,
  playing,
  startSec,
  onTime,
}: {
  uri: string;
  aspect: Aspect;
  /** The clip fills the frame (else it fits inside it). */
  fill: boolean;
  focus: { x: number; y: number } | undefined;
  /** The selected part, source seconds. */
  span: { inSec: number; outSec: number } | null;
  /** The source second under a dragged edge, or null. */
  scrubSec: number | null;
  playing: boolean;
  /** Play the whole clip from here (null: loop the selected part). */
  startSec: number | null;
  /** The source second while playing (the strip's playhead follows). */
  onTime?: (sec: number) => void;
}): ReactElement {
  const { resolveMediaFile, media } = useServices();
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  /** A video the browser can't play itself (it needs the host's headers): stills only. */
  const [stillsOnly, setStillsOnly] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    void resolveMediaFile(uri).then(
      file => {
        if (!live) return;
        if (isRemote(file)) {
          if (file.playableUrl) setSrc(file.playableUrl);
          else setStillsOnly(uri);
          return;
        }
        url = URL.createObjectURL(file);
        setSrc(url);
      },
      () => undefined,
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [uri, resolveMediaFile]);

  // Stills only: the frame under the dragged edge, else the part's first.
  const [still, setStill] = useState<string | null>(null);
  const stillSec = scrubSec ?? span?.inSec ?? 0;
  useEffect(() => {
    if (stillsOnly !== uri) return;
    let live = true;
    const timer = setTimeout(() => {
      void media.getThumbnail(uri, stillSec, STILL_WIDTH).then(
        url => {
          if (live) setStill(url);
        },
        () => undefined,
      );
    }, STILL_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [stillsOnly, uri, stillSec, media]);

  // One seek in flight; the newest asked for wins.
  const wanted = useRef<number | null>(null);
  const busy = useRef(false);
  const seekTo = (sec: number): void => {
    const v = video.current;
    if (!v) return;
    wanted.current = sec;
    if (busy.current) return;
    busy.current = true;
    v.currentTime = sec;
  };
  const onSeeked = (): void => {
    const v = video.current;
    busy.current = false;
    const next = wanted.current;
    wanted.current = null;
    if (v && next !== null && Math.abs(v.currentTime - next) > 0.02)
      seekTo(next);
  };

  const inSec = span?.inSec ?? 0;
  const outSec = span?.outSec ?? 0;
  // Still: the dragged edge, else the part's first frame.
  useEffect(() => {
    if (playing || !src) return;
    video.current?.pause();
    seekTo(scrubSec ?? inSec);
  }, [scrubSec, inSec, playing, src]);

  // Playing: from the playhead through the clip (looping), else the part on a loop.
  const timeRef = useRef(onTime);
  timeRef.current = onTime;
  useEffect(() => {
    const v = video.current;
    const whole = startSec !== null;
    if (!playing || !v || !src || (!whole && outSec <= inSec)) return;
    const from = whole ? startSec : inSec;
    v.currentTime = from;
    void v.play().catch(() => undefined);
    let frame = requestAnimationFrame(function tick() {
      if (v.ended) {
        v.currentTime = 0;
        void v.play().catch(() => undefined);
      } else if (!whole && v.currentTime >= outSec) v.currentTime = inSec;
      timeRef.current?.(v.currentTime);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      v.pause();
    };
  }, [playing, inSec, outSec, src, startSec]);

  // shortcut: object-position % centres the focus exactly only at 0, ½ and 1;
  // turn and mirror aren't shown here (the edit's player shows them).
  const fitStyle: CSSProperties = {
    objectFit: fill ? 'cover' : 'contain',
    objectPosition: `${(focus?.x ?? 0.5) * 100}% ${(focus?.y ?? 0.5) * 100}%`,
  };
  return (
    <div
      className={styles.frame}
      style={{ '--ratio': aspectRatio(aspect) } as CSSProperties}
      role="img"
      aria-label={strings.edit.trim.stage}
    >
      {stillsOnly === uri && still ? (
        <img className={styles.trimVideo} style={fitStyle} src={still} alt="" />
      ) : null}
      {src ? (
        <video
          ref={video}
          className={styles.trimVideo}
          style={fitStyle}
          src={src}
          preload="auto"
          playsInline
          onSeeked={onSeeked}
          onLoadedData={() => seekTo(scrubSec ?? inSec)}
        />
      ) : null}
    </div>
  );
}

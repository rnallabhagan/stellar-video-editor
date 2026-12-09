import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { aspectRatio } from 'stellar-core/engine/frame';
import type { Aspect, TextOverlay } from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Icon } from '../../ui/Icon';
import { clockText } from './editTime';
import { shortcutOf } from './editorKeys';
import type { EditPlayer } from './useEditPlayer';
import { TextLayer } from './TextLayer';
import { TextMover } from './TextMover';
import styles from './Viewer.module.css';

const t = strings.edit.viewer;

/**
 * The playhead, redrawn every display frame while playing (only the
 * component using it re-renders, not the editor).
 */
function useLiveSec(player: EditPlayer): number {
  const [sec, setSec] = useState(player.position);
  useEffect(() => {
    if (!player.playing) {
      setSec(player.position);
      return;
    }
    let frame = requestAnimationFrame(function tick() {
      setSec(player.now());
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [player.playing, player.position, player]);
  return sec;
}

/** The time while playing. */
function LiveTime({
  player,
  totalSec,
}: {
  player: EditPlayer;
  totalSec: number;
}): ReactElement {
  const sec = useLiveSec(player);
  const now = clockText(sec);
  const total = clockText(totalSec);
  return (
    <p className={styles.time} aria-label={t.time(now, total)}>
      <span>{now}</span>
      <span className={styles.total}> / {total}</span>
    </p>
  );
}

/** Speed's pill on the picture: the speed under the playhead. */
function LiveSpeed({
  player,
  speedAt,
}: {
  player: EditPlayer;
  speedAt: (sec: number) => string | null;
}): ReactElement | null {
  const text = speedAt(useLiveSec(player));
  return text ? (
    <span className={styles.speed} aria-hidden="true">
      {text}
    </span>
  ) : null;
}

/**
 * The viewer: the edit in its shape on the dark
 * band (dark in both themes), then play, the time, J K L and full screen.
 */
export function Viewer({
  host,
  aspect,
  player,
  totalSec,
  overlay,
  banner,
  element,
  speedAt,
  stage,
  transport,
  texts,
  textEdit,
  pan,
  canPlay = true,
}: {
  /** Where the player puts its canvas. */
  host: RefObject<HTMLDivElement | null>;
  aspect: Aspect;
  player: EditPlayer;
  /** The edit's length (known before the player has loaded it). */
  totalSec: number;
  /** Over the picture: opening, waiting for access, can't play. */
  overlay?: ReactNode;
  /** Above the picture (videos need access). */
  banner?: ReactNode;
  /** The viewer's element (F and the View menu make it full screen). */
  element?: RefObject<HTMLElement | null>;
  /** While Speed is open: the speed at an edit second ("0.3×"), or null. */
  speedAt?: (sec: number) => string | null;
  /** Shown instead of the picture (a cut's transition). */
  stage?: ReactNode;
  /** Play / pause something else than the edit (the transition loop). */
  transport?: { playing: boolean; toggle: () => void };
  /** The edit's texts, drawn over the picture. */
  texts?: readonly TextOverlay[];
  /** The text being edited: a dashed box drags it on the paused picture. */
  textEdit?: {
    text: TextOverlay;
    onMove: (x: number, y: number) => void;
  };
  /** A Fill clip's framing control (FramePan), on the paused picture. */
  pan?: ReactNode;
  /** False until the edit is fully made and loaded: Play stays off. */
  canPlay?: boolean;
}): ReactElement {
  const own = useRef<HTMLElement>(null);
  const section = element ?? own;
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onChange = (): void =>
      setFull(document.fullscreenElement === section.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [section]);

  const toggleFull = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void section.current?.requestFullscreen();
  };
  const playKey = shortcutOf('playPause');
  const ready =
    (player.status === 'ready' && canPlay) || transport !== undefined;
  const playing = transport ? transport.playing : player.playing;
  const toggle = transport ? transport.toggle : player.toggle;

  return (
    <section ref={section} className={styles.viewer} aria-label={t.label}>
      {banner}
      <div className={styles.stage}>
        {stage}
        <div
          className={styles.frame}
          style={{ '--ratio': aspectRatio(aspect) } as CSSProperties}
          hidden={stage !== undefined}
        >
          <div ref={host} className={styles.canvas} />
          {texts && texts.length > 0 ? (
            <TextLayer
              texts={texts}
              player={player}
              heldId={textEdit && !playing ? textEdit.text.id : null}
            />
          ) : null}
          {textEdit && !playing ? (
            <TextMover text={textEdit.text} onMove={textEdit.onMove} />
          ) : null}
          {pan && !textEdit && !playing && !overlay ? pan : null}
          {overlay ? <div className={styles.overlay}>{overlay}</div> : null}
          {speedAt && !overlay ? (
            <LiveSpeed player={player} speedAt={speedAt} />
          ) : null}
        </div>
      </div>
      <div className={styles.transport}>
        <button
          type="button"
          className={styles.play}
          aria-label={playing ? t.pause : t.play}
          aria-keyshortcuts="Space"
          title={`${playing ? t.pause : t.play} (${shortcutLabel(playKey)})`}
          disabled={!ready}
          onClick={toggle}
        >
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <LiveTime player={player} totalSec={totalSec} />
        <div className={styles.keys} aria-hidden="true">
          <kbd>J</kbd>
          <kbd>K</kbd>
          <kbd>L</kbd>
          <span>{t.shuttle}</span>
        </div>
        {/* iPhone Safari can't show the editor's picture full screen. */}
        {document.fullscreenEnabled === false ? null : (
          <button
            type="button"
            className={styles.full}
            aria-label={full ? t.exitFullscreen : t.fullscreen}
            title={full ? t.exitFullscreen : t.fullscreen}
            onClick={toggleFull}
          >
            <Icon name="fullscreen" />
          </button>
        )}
      </div>
    </section>
  );
}

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { clipStarts } from 'stellar-core/editing/clipCommands';
import {
  PENDING_PART_SEC,
  type PendingClip,
} from 'stellar-core/state/pendingClipsStore';
import type { TimelineClip } from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import { Icon } from '../../ui/Icon';
import { dropSlot, indexForSlot, xOf } from './timelineLayout';
import { BIN_DRAG_TYPE } from './ClipBin';
import styles from './Timeline.module.css';

const t = strings.edit.clip;
const sa = strings.edit.adding;

/** Gap between clip blocks, px. */
const CLIP_GAP = 3;
/** Clip blocks narrower than this show no name. */
const LABEL_MIN_PX = 84;
/** A press that moves less than this is a click, not a drag. */
const DRAG_START_PX = 5;
/**
 * A finger held this long on a clip lifts it (to move it); a finger that
 * moves sooner scrolls the timeline instead.
 */
export const LONG_PRESS_MS = 400;
/** A finger moving this far before the long press is a scroll. */
const TOUCH_SLOP_PX = 8;

export type ClipBlockView = {
  still: string | null | undefined;
  /** "3 · Ana’s cake". */
  label: string;
  /** For screen readers: "Clip 3, Ana’s cake, 3.0 seconds". */
  spoken: string;
};

type Drag = {
  from: number;
  pointerId: number;
  startX: number;
  /** Where in the block it was grabbed, px. */
  grabX: number;
  moving: boolean;
  /** The lifted block's left edge, and the gap it would land in. */
  x: number;
  slot: number;
  /** A finger: it moves the clip only after a long press (armed). */
  touch: boolean;
  armed: boolean;
};

/**
 * The Video lane's clips: a listbox (Tab in, ← → move, Enter
 * picks, ⌥ ← → moves the clip). Click picks a clip, right-click (or the
 * menu key) opens its menu, dragging lifts it and a garnet line shows
 * where it will land. With a finger: a tap picks, a swipe scrolls, a long
 * press lifts the clip to move it.
 */
export function VideoLane({
  clips,
  views,
  px,
  selected,
  onSelect,
  onMove,
  onMenu,
  onAddPart,
  selectedCut,
  onCut,
  onAddClips,
  addClipsKey,
  pending = [],
  nameOf = () => '',
  onRetry = () => undefined,
  onRemovePending = () => undefined,
  onLift,
}: {
  clips: readonly TimelineClip[];
  views: readonly ClipBlockView[];
  px: number;
  selected: number | null;
  onSelect: (index: number | null) => void;
  onMove: (from: number, to: number) => void;
  onMenu: (index: number, at: { x: number; y: number }) => void;
  /** A bin video dropped in gap [at]: another part of it goes there. */
  onAddPart: (uri: string, at: number) => void;
  /** The cut whose transition is open (after clip [index]), or null. */
  selectedCut: number | null;
  /** A cut dot clicked: its transition opens. */
  onCut: (index: number) => void;
  /** The "+" tile after the last clip. */
  /** Left out when the host can't hand over more videos. */
  onAddClips?: () => void;
  addClipsKey: string;
  /** Videos being added: a placeholder each after the last clip. */
  pending?: readonly PendingClip[];
  nameOf?: (uri: string) => string;
  onRetry?: (id: string) => void;
  onRemovePending?: (id: string) => void;
  /** A clip is lifted by a long press (true) or put down: stop scrolling. */
  onLift?: (lifted: boolean) => void;
}): ReactElement {
  /** Where a video dragged from the bin would land (a gap), while over the lane. */
  const [binSlot, setBinSlot] = useState<number | null>(null);
  const lane = useRef<HTMLDivElement>(null);
  const options = useRef<(HTMLDivElement | null)[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [focus, setFocus] = useState(0);
  const starts = clipStarts(clips);
  const slotAt = (clientX: number): number =>
    dropSlot(starts, (laneX(clientX) - xOf(0, px)) / px);
  const fromBin = (types: readonly string[]): boolean =>
    types.includes(BIN_DRAG_TYPE);
  const focusable = selected ?? Math.min(focus, clips.length - 1);

  const laneX = (clientX: number): number =>
    clientX - (lane.current?.getBoundingClientRect().left ?? 0);

  // A finger's long press: the timer that arms it, and (once armed) the
  // timeline must not scroll under the lifted clip (onLift locks it).
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armed = useRef(false);
  const stopPress = (): void => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };
  const lifted = drag?.armed === true;
  useEffect(() => {
    armed.current = lifted;
    if (!lifted) return;
    onLift?.(true);
    return () => onLift?.(false);
  }, [lifted, onLift]);
  useEffect(() => stopPress, []);

  const onDown = (event: PointerEvent<HTMLDivElement>, i: number): void => {
    if (event.button !== 0) return;
    const touch = event.pointerType === 'touch';
    const block = event.currentTarget;
    const pointerId = event.pointerId;
    // A mouse or pen takes the pointer at once; a finger only once its
    // long press lifts the clip (until then the timeline may scroll).
    if (!touch) block.setPointerCapture(pointerId);
    const x = laneX(event.clientX);
    setDrag({
      from: i,
      pointerId,
      startX: x,
      grabX: x - xOf(starts[i], px),
      moving: false,
      x: xOf(starts[i], px),
      slot: i,
      touch,
      armed: false,
    });
    stopPress();
    if (touch) {
      press.current = setTimeout(() => {
        press.current = null;
        armed.current = true;
        try {
          block.setPointerCapture(pointerId);
        } catch {
          // The finger already lifted.
        }
        setDrag(d =>
          d && d.pointerId === pointerId ? { ...d, armed: true } : d,
        );
      }, LONG_PRESS_MS);
    }
  };

  const onMovePointer = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const x = laneX(event.clientX);
    if (drag.touch && !drag.armed) {
      // Moved before the long press: a scroll, not a pick or a move.
      if (Math.abs(x - drag.startX) >= TOUCH_SLOP_PX) {
        stopPress();
        setDrag(null);
      }
      return;
    }
    if (!drag.moving && Math.abs(x - drag.startX) < DRAG_START_PX) return;
    const left = x - drag.grabX;
    const width = (starts[drag.from + 1] - starts[drag.from]) * px;
    const middleSec = (left + width / 2 - xOf(0, px)) / px;
    setDrag({
      ...drag,
      moving: true,
      x: left,
      slot: dropSlot(starts, middleSec),
    });
  };

  const onUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    stopPress();
    armed.current = false;
    setDrag(null);
    if (!drag.moving) {
      onSelect(drag.from);
      return;
    }
    const to = indexForSlot(drag.from, drag.slot);
    if (to !== null) onMove(drag.from, to);
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>, i: number): void => {
    const go = (to: number): void => {
      const next = Math.max(0, Math.min(clips.length - 1, to));
      setFocus(next);
      options.current[next]?.focus();
    };
    const step =
      event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (step !== 0 && event.altKey) {
      event.preventDefault();
      const to = i + step;
      if (to >= 0 && to < clips.length) {
        onMove(i, to);
        requestAnimationFrame(() => options.current[to]?.focus());
      }
    } else if (step !== 0) {
      event.preventDefault();
      go(i + step);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      go(event.key === 'Home' ? 0 : clips.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(i);
    } else if (
      event.key === 'ContextMenu' ||
      (event.shiftKey && event.key === 'F10')
    ) {
      event.preventDefault();
      const r = event.currentTarget.getBoundingClientRect();
      onMenu(i, { x: r.left + 12, y: r.bottom - 8 });
    }
  };

  const onContext = (event: MouseEvent<HTMLDivElement>, i: number): void => {
    event.preventDefault();
    // A finger's long press moves the clip; its tools are in the toolbar.
    if (drag?.touch) return;
    onMenu(i, { x: event.clientX, y: event.clientY });
  };

  const letGo = (): void => {
    stopPress();
    armed.current = false;
    setDrag(null);
  };

  return (
    <div
      ref={lane}
      className={styles.clips}
      role="listbox"
      aria-label={t.list}
      aria-orientation="horizontal"
      onPointerDown={event => {
        // A press on the empty track lets go of the clip.
        if (event.target === event.currentTarget) onSelect(null);
      }}
      onDragOver={event => {
        if (!fromBin(Array.from(event.dataTransfer.types))) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setBinSlot(slotAt(event.clientX));
      }}
      onDragLeave={() => setBinSlot(null)}
      onDrop={event => {
        const uri = event.dataTransfer.getData(BIN_DRAG_TYPE);
        setBinSlot(null);
        if (!uri) return;
        event.preventDefault();
        event.stopPropagation();
        onAddPart(uri, slotAt(event.clientX));
      }}
    >
      {clips.map((clip, i) => {
        const view = views[i];
        const left = xOf(starts[i], px);
        const width = Math.max(2, (starts[i + 1] - starts[i]) * px - CLIP_GAP);
        const lifted = drag?.moving && drag.from === i;
        return (
          <div
            key={clip.id}
            ref={el => {
              options.current[i] = el;
            }}
            role="option"
            aria-selected={selected === i}
            aria-label={view?.spoken}
            tabIndex={i === focusable ? 0 : -1}
            className={styles.clip}
            data-selected={selected === i ? 'true' : undefined}
            data-still={
              view && view.still === undefined ? 'loading' : undefined
            }
            data-lifted={
              lifted || (drag?.armed && drag.from === i) ? 'true' : undefined
            }
            style={{
              left: lifted && drag ? drag.x : left,
              width,
              backgroundImage: view?.still ? `url("${view.still}")` : undefined,
            }}
            onPointerDown={e => onDown(e, i)}
            onPointerMove={onMovePointer}
            onPointerUp={onUp}
            onPointerCancel={letGo}
            onLostPointerCapture={letGo}
            onContextMenu={e => onContext(e, i)}
            onKeyDown={e => onKey(e, i)}
            onFocus={() => setFocus(i)}
          >
            {width >= LABEL_MIN_PX && view ? (
              <span className={styles.clipLabel}>{view.label}</span>
            ) : null}
            {/* Its effects: a rose bar each along the bottom (as the phone). */}
            {(clip.effects ?? []).map(e => (
              <span
                key={e.type}
                className={styles.effectBar}
                title={strings.edit.timeline.effectBar(
                  strings.edit.effects.names[e.type] ?? e.type,
                )}
                style={{
                  left: (e.startSec ?? 0) * px,
                  width: Math.max(4, (e.durationSec ?? 0) * px),
                }}
              />
            ))}
          </div>
        );
      })}
      {/* A dot on every cut: quiet for a plain cut, the
          transition icon when one is set, garnet with a ring when open. */}
      {clips.slice(0, -1).map((clip, i) => {
        const type = clip.transitionOut?.type ?? 'cut';
        const open = selectedCut === i;
        return (
          <button
            key={`t-${clip.id}`}
            type="button"
            className={styles.cutDot}
            data-set={type !== 'cut' || undefined}
            data-open={open || undefined}
            style={{ left: xOf(starts[i + 1], px) - 13 }}
            aria-label={strings.edit.transition.dot(
              i + 1,
              i + 2,
              strings.edit.transition.names[type],
            )}
            aria-pressed={open}
            onPointerDown={event => event.stopPropagation()}
            onClick={() => onCut(i)}
          >
            {type !== 'cut' ? <Icon name="transition" size={14} /> : null}
          </button>
        );
      })}
      {/* Videos being added: one quiet tile each, about a part long. */}
      {pending.map((p, k) => {
        const name = p.name ?? nameOf(p.uri);
        const failed = p.status === 'failed';
        const slot = PENDING_PART_SEC * px;
        return (
          <div
            key={p.id}
            className={styles.pending}
            data-failed={failed || undefined}
            role="group"
            aria-label={
              failed
                ? sa.pendingFailed(name)
                : p.downloaded !== undefined
                ? sa.pendingDownloaded(name, p.downloaded)
                : sa.pendingLabel(name)
            }
            aria-busy={!failed}
            style={{
              left: xOf(starts[clips.length], px) + k * slot,
              width: Math.max(2, slot - CLIP_GAP),
            }}
            onPointerDown={event => event.stopPropagation()}
          >
            {p.thumbnail ? (
              <img className={styles.pendingThumb} src={p.thumbnail} alt="" />
            ) : null}
            <span className={styles.pendingTop}>
              {failed ? (
                <Icon name="alert" size={16} />
              ) : (
                <span className={styles.spinner} aria-hidden="true" />
              )}
              <span className={styles.pendingName}>
                {failed ? sa.failedShort : name}
              </span>
            </span>
            {failed ? (
              <span className={styles.pendingActions}>
                <button
                  type="button"
                  className={styles.pendingButton}
                  aria-label={sa.retry(name)}
                  title={sa.retry(name)}
                  onClick={() => onRetry(p.id)}
                >
                  <Icon name="undo" size={14} />
                </button>
                <button
                  type="button"
                  className={styles.pendingButton}
                  aria-label={sa.remove(name)}
                  title={sa.remove(name)}
                  onClick={() => onRemovePending(p.id)}
                >
                  <Icon name="close" size={14} />
                </button>
              </span>
            ) : (
              <>
                {/* "45% Analysing": the number first, so a narrow tile
                    cuts the word, never the number. */}
                <span className={styles.pendingNote}>
                  {p.stage !== 'loading' && p.progress === 1 ? (
                    sa.ready
                  ) : (
                    <>
                      {p.progress !== null ? (
                        <span className={styles.pendingPercent}>
                          {sa.percent(p.progress)}{' '}
                        </span>
                      ) : null}
                      {p.progress === null && p.stage !== 'loading'
                        ? sa.queued
                        : sa.stage[p.stage ?? 'analysing']}
                      {p.progress === null && p.stage === 'loading' ? '…' : ''}
                    </>
                  )}
                </span>
                {p.downloaded !== undefined ? (
                  <span
                    className={`${styles.pendingBar} ${styles.pendingBuffered}`}
                    style={{ transform: `scaleX(${p.downloaded})` }}
                    aria-hidden="true"
                  />
                ) : null}
                {p.progress !== null ? (
                  <span
                    className={styles.pendingBar}
                    style={{ transform: `scaleX(${p.progress})` }}
                    aria-hidden="true"
                  />
                ) : null}
              </>
            )}
          </div>
        );
      })}
      {/* "+" after the last clip: Add clips (as File → Add clips…). */}
      {onAddClips ? (
        <button
          type="button"
          className={styles.addTile}
          style={{
            left:
              xOf(starts[clips.length], px) +
              pending.length * PENDING_PART_SEC * px +
              6,
          }}
          aria-label={`${strings.edit.timeline.addClips} (${addClipsKey})`}
          aria-keyshortcuts="Meta+O"
          title={`${strings.edit.timeline.addClips} (${addClipsKey})`}
          onPointerDown={event => event.stopPropagation()}
          onClick={onAddClips}
        >
          <Icon name="plus" size={22} />
        </button>
      ) : null}
      {binSlot !== null ? (
        <span
          className={styles.dropLine}
          style={{ left: xOf(starts[binSlot], px) - 2 }}
          aria-hidden="true"
        />
      ) : null}
      {drag?.moving ? (
        <span
          className={styles.dropLine}
          style={{ left: xOf(starts[drag.slot], px) - 2 }}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}

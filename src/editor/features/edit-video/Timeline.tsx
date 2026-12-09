import type { TimeDrag } from 'stellar-core/engine/text';
import type { TextOverlay } from 'stellar-core/types/timeline';
import {
  PENDING_PART_SEC,
  type PendingClip,
} from 'stellar-core/state/pendingClipsStore';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Timeline as EditTimeline } from 'stellar-core/types/timeline';
import { laneCount, textLanes } from 'stellar-core/utils/textLanes';
import { strings } from '../../i18n/en';
import { Icon } from '../../ui/Icon';
import { Switch } from '../../ui/Switch';
import { clockText, FRAME_SEC } from './editTime';
import styles from './Timeline.module.css';
import {
  clampZoom,
  contentWidth,
  fitZoom,
  followScroll,
  rulerMarks,
  scrollKeeping,
  secAt,
  xOf,
  ZOOM,
} from './timelineLayout';
import type { EditPlayer } from './useEditPlayer';
import { VideoLane, type ClipBlockView } from './VideoLane';

const t = strings.edit.timeline;

/** Gap between clip blocks, px. */
const CLIP_GAP = 3;
/** Height of one row of the text lane (design: text 30). */
const TEXT_ROW = 26;
/** The Text lane shows this many rows, then scrolls. */
const TEXT_ROWS_SHOWN = 3;
/** Pointers this close to a text block's end resize it; else it moves. */
const TEXT_EDGE_PX = 8;

export type TimelineClipView = ClipBlockView;

export type TimelineControls = {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
};

/**
 * The timeline (full width under the viewer): the
 * edit's clips, texts and music against time, the playhead through all of
 * them. Drag along the ruler to move the playhead; ⌘ + wheel, a trackpad
 * pinch or two fingers zoom. Clips are picked, moved and opened from their lane (VideoLane).
 */
export function Timeline({
  timeline,
  totalSec,
  player,
  clips,
  waveform,
  trackName,
  bpm,
  beatSecs,
  loading,
  long,
  onSnap,
  onClipSound,
  onMuteMusic,
  onPickMusic,
  onMusicMenu,
  onAddClips,
  addClipsKey,
  onAddText,
  pending = [],
  texts: textsShown,
  selectedText = null,
  onTextSelect = () => undefined,
  onTextDrag = () => undefined,
  nameOf,
  onRetryPending,
  onRemovePending,
  selected,
  onSelect,
  onMove,
  onMenu,
  onTransition,
  onAddPart,
  controls,
  body,
  bodyOnly = false,
  selectedCut = null,
  onCut = () => undefined,
  hidden = false,
  head,
  zoomLocked = false,
}: {
  timeline: EditTimeline;
  totalSec: number;
  player: EditPlayer;
  clips: readonly TimelineClipView[];
  /** Music loudness per 1/20 s from the music's start point (null: not yet). */
  waveform: number[] | null;
  trackName: string;
  bpm: number;
  /** Beats, edit seconds, while Cut on the beat is on (marks on the ruler and music). */
  beatSecs?: readonly number[];
  /** Pictures and the waveform aren't ready: plain lanes hold the layout. */
  loading: boolean;
  long: boolean;
  onSnap: (on: boolean) => void;
  onClipSound: (on: boolean) => void;
  onMuteMusic: (muted: boolean) => void;
  /** The music picker (a click on the Music lane). */
  onPickMusic: () => void;
  /** The Music lane's menu (right-click or the menu key). */
  onMusicMenu: (at: { x: number; y: number }) => void;
  /** The "+" tile after the last clip: Add clips. */
  /** Left out when the host can't hand over more videos. */
  onAddClips?: () => void;
  /** Add clips' shortcut as shown ("⌘O"). */
  addClipsKey: string;
  /** "+ Text": the Text tool, a new text at the playhead. */
  onAddText: () => void;
  /** The texts to show (the Text tool's draft while it is open). */
  texts?: readonly TextOverlay[];
  selectedText?: string | null;
  onTextSelect?: (id: string) => void;
  /** A text block dragged by [deltaSec] (move, or an end); [done] on release. */
  onTextDrag?: (
    id: string,
    mode: TimeDrag,
    deltaSec: number,
    done: boolean,
  ) => void;
  /** Videos being added (placeholders after the last clip). */
  pending?: readonly PendingClip[];
  nameOf?: (uri: string) => string;
  onRetryPending?: (id: string) => void;
  onRemovePending?: (id: string) => void;
  /** The picked clip (its tools show in the inspector). */
  selected: number | null;
  onSelect: (index: number | null) => void;
  onMove: (from: number, to: number) => void;
  onMenu: (index: number, at: { x: number; y: number }) => void;
  /** The transition at the cut nearest the playhead. */
  onTransition: () => void;
  onAddPart: (uri: string, at: number) => void;
  /** Filled with the zoom actions (the View menu and its keys use them). */
  controls?: RefObject<TimelineControls | null>;
  /** Shown instead of the lanes (Trim: the clip's whole video). */
  body?: ReactNode;
  /** The body takes the whole panel, tool row too (Speed's curve). */
  bodyOnly?: boolean;
  /** The cut whose transition is open, and what a cut dot does. */
  selectedCut?: number | null;
  onCut?: (index: number) => void;
  /** Kept (its zoom and scroll too) but not shown: a phone panel has its room. */
  hidden?: boolean;
  /** Shown in place of the tool row's tools (a phone's picked clip). */
  head?: ReactNode;
  /** No zooming (pinch, keys, buttons, Fit) while videos load or are analysed. */
  zoomLocked?: boolean;
}): ReactElement {
  const [px, setPx] = useState<number>(ZOOM.start);
  const scroller = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  // Room after the last clip for the "+" tile.
  const width =
    contentWidth(totalSec, px) +
    pending.length * PENDING_PART_SEC * px +
    ADD_TILE_ROOM;
  const snap = timeline.snapToBeat !== false;
  const musicOn = !timeline.music.off;
  const muted = musicOn && timeline.music.muted === true;
  const clipSound = timeline.keepOriginalAudio;

  // The playhead: every display frame while playing (the view follows it),
  // else where the player stopped.
  useEffect(() => {
    const line = playhead.current;
    if (!line) return;
    const place = (sec: number): number => {
      const x = xOf(sec, px);
      line.style.transform = `translateX(${x}px)`;
      return x;
    };
    if (!player.playing) {
      place(player.position);
      return;
    }
    let frame = requestAnimationFrame(function tick() {
      const x = place(player.now());
      const view = scroller.current;
      if (view && !scrubbing.current) {
        const next = followScroll(x, view.scrollLeft, view.clientWidth);
        if (next !== view.scrollLeft) view.scrollLeft = next;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [player, player.playing, player.position, px]);

  /** Fit: the whole edit in view. */
  const fit = (): void => {
    const view = scroller.current;
    if (!view || zoomLockedRef.current) return;
    setPx(fitZoom(totalSec, view.clientWidth));
    view.scrollLeft = 0;
  };

  // View menu and keys (⌘= ⌘- ⇧Z) reach the zoom through [controls].
  useEffect(() => {
    if (!controls) return;
    controls.current = {
      zoomIn: () => zoomRef.current(pxRef.current * 1.25),
      zoomOut: () => zoomRef.current(pxRef.current / 1.25),
      fit: () => fitRef.current(),
    };
    return () => {
      controls.current = null;
    };
  }, [controls]);

  /** Zooms to [next], keeping the moment at [viewX] where it is. */
  const zoomTo = (next: number, viewX?: number): void => {
    if (zoomLockedRef.current) return;
    const view = scroller.current;
    const zoom = clampZoom(next);
    if (!view) {
      setPx(zoom);
      return;
    }
    const at = viewX ?? view.clientWidth / 2;
    // The zoom now, not the last render's: a pinch moves many times a frame.
    const sec = secAt(view.scrollLeft + at, pxRef.current, totalSec);
    pxRef.current = zoom;
    setPx(zoom);
    requestAnimationFrame(() => {
      view.scrollLeft = scrollKeeping(sec, at, zoom);
    });
  };

  const lanesShown = body === undefined;
  // ⌘ + wheel (or a trackpad pinch, which arrives as ctrl + wheel) zooms.
  // A listener of our own: React's wheel handler can't stop the page zoom.
  const zoomRef = useRef(zoomTo);
  const fitRef = useRef(fit);
  useEffect(() => {
    zoomRef.current = zoomTo;
    fitRef.current = fit;
  });
  const pxRef = useRef(px);
  useEffect(() => {
    pxRef.current = px;
  }, [px]);
  const zoomLockedRef = useRef(zoomLocked);
  useEffect(() => {
    zoomLockedRef.current = zoomLocked;
  }, [zoomLocked]);
  /**
   * Stops the lanes scrolling while two fingers pinch or a lifted clip is
   * dragged. Not by cancelling touch moves: a listener that may cancel
   * them makes every swipe wait for the page, which stuttered while videos
   * were loading and being analysed.
   */
  const lockScroll = useCallback((locked: boolean): void => {
    const view = scroller.current;
    if (!view) return;
    if (locked) view.dataset.locked = '';
    else delete view.dataset.locked;
  }, []);
  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const onWheel = (event: WheelEvent): void => {
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      const rect = view.getBoundingClientRect();
      zoomRef.current(
        pxRef.current * Math.exp(-event.deltaY * 0.01),
        event.clientX - rect.left,
      );
    };
    // Two fingers pinch the timeline in and out (the page itself doesn't
    // zoom: the lanes allow only sideways panning).
    let pinch: { gap: number; px: number } | null = null;
    const gapOf = (touches: TouchList): number =>
      Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY,
      );
    const onTouchStart = (event: TouchEvent): void => {
      if (event.touches.length !== 2 || zoomLockedRef.current) return;
      pinch = { gap: Math.max(1, gapOf(event.touches)), px: pxRef.current };
      lockScroll(true);
    };
    const onTouchMove = (event: TouchEvent): void => {
      if (!pinch || event.touches.length !== 2) return;
      const rect = view.getBoundingClientRect();
      const midX =
        (event.touches[0].clientX + event.touches[1].clientX) / 2 - rect.left;
      zoomRef.current((pinch.px * gapOf(event.touches)) / pinch.gap, midX);
    };
    const onTouchEnd = (event: TouchEvent): void => {
      if (event.touches.length >= 2 || !pinch) return;
      pinch = null;
      lockScroll(false);
    };
    view.addEventListener('wheel', onWheel, { passive: false });
    // Passive: a swipe scrolls on its own, never waiting for the page.
    view.addEventListener('touchstart', onTouchStart, { passive: true });
    view.addEventListener('touchmove', onTouchMove, { passive: true });
    view.addEventListener('touchend', onTouchEnd);
    view.addEventListener('touchcancel', onTouchEnd);
    return () => {
      view.removeEventListener('wheel', onWheel);
      view.removeEventListener('touchstart', onTouchStart);
      view.removeEventListener('touchmove', onTouchMove);
      view.removeEventListener('touchend', onTouchEnd);
      view.removeEventListener('touchcancel', onTouchEnd);
    };
    // The lanes (and their scroller) come back after Trim or Speed.
  }, [lanesShown, lockScroll]);

  const secFromPointer = (event: PointerEvent<HTMLElement>): number => {
    const view = scroller.current;
    if (!view) return 0;
    const rect = view.getBoundingClientRect();
    return secAt(event.clientX - rect.left + view.scrollLeft, px, totalSec);
  };

  const onRulerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubbing.current = true;
    player.hold(true);
    player.seek(secFromPointer(event));
  };
  const onRulerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (scrubbing.current) player.seek(secFromPointer(event));
  };
  const onRulerUp = (): void => {
    if (!scrubbing.current) return;
    scrubbing.current = false;
    player.hold(false);
  };

  // Held arrow keys repeat faster than frames: steps add up here and the
  // player seeks once a frame (a seek per key re-rendered the editor in a
  // burst and hit React's update limit; owner's demo report).
  const keySeek = useRef<{ to: number; frame: number } | null>(null);
  useEffect(
    () => () => {
      if (keySeek.current) cancelAnimationFrame(keySeek.current.frame);
    },
    [],
  );
  const onPlayheadKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 1 : FRAME_SEC;
    const from = keySeek.current?.to ?? player.now();
    const moves: Record<string, number> = {
      ArrowLeft: from - step,
      ArrowRight: from + step,
      ArrowDown: from - step,
      ArrowUp: from + step,
      PageDown: from - 5,
      PageUp: from + 5,
      Home: 0,
      End: totalSec,
    };
    const to = moves[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const target = Math.min(totalSec, Math.max(0, to));
    if (keySeek.current) {
      keySeek.current.to = target;
      return;
    }
    keySeek.current = {
      to: target,
      frame: requestAnimationFrame(() => {
        const next = keySeek.current?.to;
        keySeek.current = null;
        if (next !== undefined) player.seek(next);
      }),
    };
  };

  const texts = textsShown ?? timeline.overlays ?? [];
  const rows = textLanes(texts);
  const textRows = Math.max(1, laneCount(rows));
  const textLaneH = Math.min(textRows, TEXT_ROWS_SHOWN) * TEXT_ROW + 10;

  // A text block: a click picks it, a drag moves it or one of its ends.
  const textDrag = useRef<{
    id: string;
    mode: TimeDrag;
    startX: number;
    pointerId: number;
    moved: boolean;
  } | null>(null);
  const onTextDown = (
    event: PointerEvent<HTMLButtonElement>,
    id: string,
  ): void => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const edge = Math.min(TEXT_EDGE_PX, box.width / 4);
    event.currentTarget.setPointerCapture(event.pointerId);
    textDrag.current = {
      id,
      mode: x <= edge ? 'start' : x >= box.width - edge ? 'end' : 'move',
      startX: event.clientX,
      pointerId: event.pointerId,
      moved: false,
    };
  };
  const onTextMove = (event: PointerEvent<HTMLButtonElement>): void => {
    const d = textDrag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const dx = event.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    onTextDrag(d.id, d.mode, dx / px, false);
  };
  const onTextUp = (event: PointerEvent<HTMLButtonElement>): void => {
    const d = textDrag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    textDrag.current = null;
    if (d.moved)
      onTextDrag(d.id, d.mode, (event.clientX - d.startX) / px, true);
    else onTextSelect(d.id);
  };
  const peak = waveform ? Math.max(1e-6, ...waveform) : 1;

  return (
    <section className={styles.timeline} aria-label={t.label} hidden={hidden}>
      <div
        className={styles.tools}
        role="toolbar"
        aria-label={t.tools}
        hidden={bodyOnly && body !== undefined}
      >
        {head ?? (
          <>
            <button
              type="button"
              className={styles.tool}
              title={t.transitionTip}
              disabled={timeline.clips.length < 2}
              onClick={onTransition}
            >
              <Icon name="transition" size={18} />
              {t.transition}
            </button>
            {long ? null : (
              <span className={styles.snap}>
                <Icon name="magnet" size={18} />
                <span id="tl-snap">{strings.edit.settings.beat}</span>
                <Switch checked={snap} onChange={onSnap} labelledBy="tl-snap" />
              </span>
            )}
            <span className={styles.tempo}>
              {long
                ? clockText(totalSec)
                : t.tempo(Math.round(bpm), Math.round(totalSec))}
            </span>
            <button
              type="button"
              className={styles.round}
              aria-label={t.zoomOut}
              title={t.zoomOut}
              disabled={zoomLocked || px <= ZOOM.min}
              onClick={() => zoomTo(px / 1.25)}
            >
              <Icon name="minus" />
            </button>
            <input
              type="range"
              className={styles.zoom}
              aria-label={t.zoom}
              min={ZOOM.min}
              max={ZOOM.max}
              step={1}
              disabled={zoomLocked}
              value={Math.round(px)}
              onChange={e => zoomTo(Number(e.currentTarget.value))}
            />
            <button
              type="button"
              className={styles.round}
              aria-label={t.zoomIn}
              title={t.zoomIn}
              disabled={zoomLocked || px >= ZOOM.max}
              onClick={() => zoomTo(px * 1.25)}
            >
              <Icon name="plus" />
            </button>
            <button
              type="button"
              className={styles.fit}
              aria-label={t.fitLabel}
              disabled={zoomLocked}
              onClick={fit}
            >
              {t.fit}
            </button>
          </>
        )}
      </div>

      {body ?? (
        <div className={styles.body}>
          <div className={styles.heads}>
            <div className={styles.rulerHead} />
            <div className={`${styles.head} ${styles.videoHead}`}>
              <Icon name="film" size={20} />
              <span className={styles.headName}>{t.video}</span>
              <button
                type="button"
                className={styles.sound}
                aria-label={clipSound ? t.clipSoundOn : t.clipSoundOff}
                title={clipSound ? t.clipSoundOn : t.clipSoundOff}
                aria-pressed={!clipSound}
                onClick={() => onClipSound(!clipSound)}
              >
                <Icon name={clipSound ? 'volume' : 'mute'} size={18} />
              </button>
            </div>
            <div className={styles.head} style={{ height: textLaneH }}>
              <Icon name="text" size={20} />
              <span className={styles.headName}>{t.text}</span>
              <button
                type="button"
                className={styles.sound}
                aria-label={t.addText}
                title={t.addText}
                onClick={onAddText}
              >
                <Icon name="plus" size={18} />
              </button>
            </div>
            <div className={`${styles.head} ${styles.musicHead}`}>
              <Icon name="music" size={20} />
              <span className={styles.headName}>{t.music}</span>
              {long || !musicOn ? null : (
                <button
                  type="button"
                  className={styles.sound}
                  aria-label={muted ? t.musicOff : t.musicOn}
                  title={muted ? t.musicOff : t.musicOn}
                  aria-pressed={muted}
                  onClick={() => onMuteMusic(!muted)}
                >
                  <Icon name={muted ? 'mute' : 'volume'} size={18} />
                </button>
              )}
            </div>
          </div>

          <div ref={scroller} className={styles.scroller}>
            <div className={styles.content} style={{ width }}>
              <div
                className={styles.ruler}
                onPointerDown={onRulerDown}
                onPointerMove={onRulerMove}
                onPointerUp={onRulerUp}
                onPointerCancel={onRulerUp}
                // Capture lost without an up (the ruler re-rendered away,
                // capture released): end the scrub, or the playhead and
                // the view stop following playback.
                onLostPointerCapture={onRulerUp}
              >
                {beatSecs && bpm > 0 && (60 / bpm) * px >= 6
                  ? beatSecs
                      .filter(b => b >= 0 && b <= totalSec)
                      .map(b => (
                        <span
                          key={b}
                          className={styles.beatTick}
                          style={{ left: xOf(b, px) }}
                          aria-hidden="true"
                        />
                      ))
                  : null}
                {rulerMarks(totalSec, px).map(mark => (
                  <span
                    key={mark.sec}
                    className={styles.mark}
                    style={{ left: xOf(mark.sec, px) }}
                  >
                    {mark.label}
                  </span>
                ))}
              </div>

              <div className={`${styles.band} ${styles.videoBand}`}>
                {/* While loading, only the clips still coming (a new edit's
                    picked clips as they're analysed) show here. */}
                {loading && pending.length === 0 ? null : (
                  <VideoLane
                    clips={timeline.clips}
                    views={clips}
                    px={px}
                    selected={selected}
                    onSelect={onSelect}
                    onMove={onMove}
                    onMenu={onMenu}
                    onAddPart={onAddPart}
                    selectedCut={selectedCut}
                    onCut={onCut}
                    onAddClips={onAddClips}
                    addClipsKey={addClipsKey}
                    pending={pending}
                    nameOf={nameOf}
                    onRetry={onRetryPending}
                    onRemovePending={onRemovePending}
                    onLift={lockScroll}
                  />
                )}
              </div>

              <div
                className={`${styles.band} ${styles.textBand}`}
                style={{ height: textLaneH }}
              >
                {loading ? null : texts.length === 0 ? (
                  <button
                    type="button"
                    className={styles.addText}
                    aria-label={t.addText}
                    title={t.addText}
                    onClick={onAddText}
                  >
                    <Icon name="plus" size={16} />
                    {t.textButton}
                  </button>
                ) : (
                  texts.map((text, i) => {
                    const blank = text.text.trim() === '';
                    return (
                      <button
                        key={text.id}
                        type="button"
                        className={
                          text.styleId === 'caption'
                            ? `${styles.text} ${styles.caption}`
                            : styles.text
                        }
                        data-selected={text.id === selectedText || undefined}
                        data-blank={blank || undefined}
                        aria-label={t.textBlock(
                          blank ? t.newText : text.text,
                          clockText(text.startSec),
                        )}
                        aria-pressed={text.id === selectedText}
                        style={{
                          left: xOf(text.startSec, px),
                          width: Math.max(
                            TEXT_MIN_PX,
                            (text.endSec - text.startSec) * px - CLIP_GAP,
                          ),
                          top: 5 + rows[i] * TEXT_ROW,
                        }}
                        onPointerDown={e => onTextDown(e, text.id)}
                        onPointerMove={onTextMove}
                        onPointerUp={onTextUp}
                        onPointerCancel={() => (textDrag.current = null)}
                        onLostPointerCapture={() => (textDrag.current = null)}
                      >
                        {blank ? t.newText : text.text}
                      </button>
                    );
                  })
                )}
              </div>

              <div
                className={`${styles.band} ${styles.musicBand}`}
                data-muted={muted || undefined}
              >
                {beatSecs && bpm > 0 && (60 / bpm) * px >= 6
                  ? beatSecs
                      .filter(b => b >= 0 && b <= totalSec)
                      .map(b => (
                        <span
                          key={b}
                          className={styles.beatLine}
                          style={{ left: xOf(b, px) }}
                          aria-hidden="true"
                        />
                      ))
                  : null}
                {loading ? null : (
                  <>
                    {/* The whole lane: click picks music, right-click or
                        the menu key opens its menu. */}
                    <button
                      type="button"
                      className={styles.musicHit}
                      aria-label={
                        musicOn ? t.musicLane(trackName) : t.musicLaneEmpty
                      }
                      aria-haspopup="dialog"
                      title={t.musicLaneTip}
                      onClick={onPickMusic}
                      onKeyDown={event => {
                        if (
                          event.key !== 'ContextMenu' &&
                          !(event.shiftKey && event.key === 'F10')
                        ) {
                          return;
                        }
                        event.preventDefault();
                        const box = event.currentTarget.getBoundingClientRect();
                        onMusicMenu({ x: box.left + 16, y: box.bottom });
                      }}
                      onContextMenu={event => {
                        event.preventDefault();
                        // The menu key reports 0, 0: open under the lane's start.
                        const box = event.currentTarget.getBoundingClientRect();
                        onMusicMenu(
                          event.clientX === 0 && event.clientY === 0
                            ? { x: box.left + 16, y: box.bottom }
                            : { x: event.clientX, y: event.clientY },
                        );
                      }}
                    />
                    <span
                      className={musicOn ? styles.track : styles.trackOff}
                      style={{ left: LANE_NAME_X }}
                      aria-hidden="true"
                    >
                      <Icon name={muted ? 'mute' : 'music'} size={18} />
                      {musicOn ? trackName : t.noMusic}
                      {muted ? (
                        <span className={styles.mutedTag}>{t.muted}</span>
                      ) : null}
                      {musicOn ? null : (
                        <span className={styles.addMusic}>
                          <Icon name="plus" size={14} />
                          {t.addMusic}
                        </span>
                      )}
                    </span>
                    {waveform && waveform.length > 0 ? (
                      <svg
                        className={styles.wave}
                        style={{ left: xOf(0, px), width: totalSec * px }}
                        viewBox={`0 0 ${waveform.length} 1`}
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        {waveform.map((v, i) => {
                          const h = Math.max(0.04, v / peak) * 0.9;
                          return (
                            <rect
                              key={i}
                              x={i}
                              y={(1 - h) / 2}
                              width={0.55}
                              height={h}
                            />
                          );
                        })}
                      </svg>
                    ) : null}
                  </>
                )}
              </div>

              <div
                ref={playhead}
                className={styles.playhead}
                role="slider"
                tabIndex={0}
                aria-label={t.ruler}
                aria-valuemin={0}
                aria-valuemax={Math.round(totalSec * 10) / 10}
                aria-valuenow={Math.round(player.position * 10) / 10}
                aria-valuetext={clockText(player.position)}
                onKeyDown={onPlayheadKey}
              >
                <span className={styles.knob} />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Text blocks stay at least this wide, so a few letters show. */
const TEXT_MIN_PX = 44;
/** Where the track name sits in the music lane. */
const LANE_NAME_X = 0;
/** Room after the last clip for the "+" (Add clips) tile, px. */
const ADD_TILE_ROOM = 76;

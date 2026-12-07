import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import {
  dragEdge,
  edgeBlocked,
  slideSpan,
  SLIDE_STEP_SEC,
} from 'stellar-core/engine/trim';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Icon } from '../../ui/Icon';
import { shortcutOf } from './editorKeys';
import { rulerMarks } from './timelineLayout';
import styles from './TrimStrip.module.css';

const t = strings.edit.trim;

export type Span = { inSec: number; outSec: number };
/** A part of this video in the edit; [n] is its place in the edit. */
export type TrimBox = Span & { id: string; n: number; user: boolean };
/** A part found in this video but left out. */
export type TrimSpare = Span & { id: string };

/** Distinct stills fetched along the video; frame slots share the nearest. */
export const TRIM_STILLS = 24;
/** Frames are this wide and cropped, never stretched (phone: 40 dp). */
const FRAME_W = 48;
/** The strip is at least this many px per second, so a part is easy to hold. */
const MIN_PPS = 28;
/** Boxes are drawn this far inside their span, so neighbours show a gap. */
const INSET = 3;
/** Pointers this close to an edge (inside or out) trim it; the middle slides. */
const EDGE_HIT = 14;
/** Room each side of the strip for the outer grips (CSS .lane margin). */
const SIDE = 20;

type Mode = 'start' | 'end' | 'move';
const sec1 = (x: number): string => x.toFixed(1);

/**
 * Trim's strip (phone Trim, owner 2026-12-02): the clip's whole video, with
 * every part of it in the edit as a numbered box and the parts Stellar left
 * out dashed. The selected box gets a thin frame with grip tabs and the video
 * outside it dims. Drag an edge to trim (whole steps), the middle to slide
 * (0.1 s); a box stops against its neighbours and the video's ends, that
 * edge turning rose. Focus an edge and use ← →; Tab walks the boxes. Click
 * an empty stretch for "Add part here".
 */
export function TrimStrip({
  title,
  sourceSec,
  boxes,
  spares,
  selectedId,
  bounds,
  stepSec,
  beats,
  best,
  stills,
  onSelect,
  onSpan,
  onDelete,
  onAdd,
  onAddAt,
  onAllBest,
  onFind,
  onScrub,
  onDragging,
  headSec,
  onSeek,
}: {
  title: string;
  sourceSec: number;
  boxes: readonly TrimBox[];
  spares: readonly TrimSpare[];
  /** A box's or a spare's id. */
  selectedId: string | null;
  /** Where the selected box may go: the video, minus its neighbours. */
  bounds: { lo: number; hi: number };
  /** Edge steps, seconds: a beat (× speed), or 0.1 s with Cut on the beat off. */
  stepSec: number;
  /** Readout in beats too (Cut on the beat). */
  beats: boolean;
  /** The best part, once found. */
  best: Span | null;
  /** Stills at even times across the video (undefined while decoding). */
  stills: readonly (string | null | undefined)[];
  onSelect: (id: string) => void;
  /** The selected box now covers [span]. */
  onSpan: (id: string, span: Span) => void;
  onDelete: (id: string) => void;
  /** Puts a left-out part into the edit. */
  onAdd: (id: string) => void;
  /** Add part here: a new part from source second [sec]. */
  onAddAt: (sec: number) => void;
  onAllBest: () => void;
  /** Find best part: the strongest stretch for the selected part. */
  onFind: () => void;
  /** The source second under the dragged edge (the picture follows it). */
  onScrub?: (sec: number) => void;
  /** A drag of the selected box starts (true) or ends (false). */
  onDragging?: (on: boolean) => void;
  /** The trim picture's playhead, source seconds (null: none shown). */
  headSec?: number | null;
  /** A press or drag on the film (not on a part) moves the playhead here. */
  onSeek?: (sec: number) => void;
}): ReactElement {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() =>
      setWidth(el.clientWidth - 2 * SIDE),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const pps = sourceSec > 0 ? Math.max(width / sourceSec, MIN_PPS) : MIN_PPS;
  const stripW = Math.max(width, sourceSec * pps);
  const x = (sec: number): number => sec * pps;
  const marks = rulerMarks(sourceSec, pps);

  const box = boxes.find(b => b.id === selectedId) ?? null;
  const spare = box ? null : spares.find(s => s.id === selectedId) ?? null;

  // A drag of the selected box: where it began and how it stands.
  const [drag, setDrag] = useState<{
    mode: Mode;
    startX: number;
    from: Span;
    pointerId: number;
    live: Span;
    stop: -1 | 0 | 1;
  } | null>(null);
  const [addAt, setAddAt] = useState<number | null>(null);

  // Open on the selected part, in the middle of the view.
  const centred = useRef<string | null>(null);
  const target = box ?? spare;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !target || centred.current === target.id) return;
    centred.current = target.id;
    const mid =
      SIDE + x((target.inSec + target.outSec) / 2) - el.clientWidth / 2;
    if (mid < el.scrollLeft || mid > el.scrollLeft + el.clientWidth / 2) {
      el.scrollLeft = Math.max(0, mid);
    }
  });

  // A box picked with the keyboard keeps the focus on its new frame.
  const middle = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    middle.current?.focus({ preventScroll: true });
  }, [selectedId]);
  const pick = (id: string, fromKeys: boolean): void => {
    refocus.current = fromKeys;
    onSelect(id);
  };

  const shown = drag?.live ?? box ?? spare;
  const stop = drag?.stop ?? 0;

  /** The frame to show for a drag: the edge being moved (a move: its start). */
  const edgeSec = (span: Span, mode: Mode): number =>
    mode === 'end' ? Math.max(span.inSec, span.outSec - 1 / 30) : span.inSec;

  const step = (from: Span, mode: Mode, d: number) => {
    if (mode === 'move') {
      const s = slideSpan(from, d, bounds);
      const side: -1 | 0 | 1 = !s.blocked ? 0 : d < 0 ? -1 : 1;
      return { span: { inSec: s.inSec, outSec: s.outSec }, side };
    }
    const span = dragEdge(from, mode, d, stepSec, bounds);
    const blocked = edgeBlocked(from, mode, d, stepSec, bounds);
    const side: -1 | 0 | 1 = !blocked ? 0 : mode === 'start' ? -1 : 1;
    return { span, side };
  };

  const onDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (!box || event.button !== 0) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const local = event.clientX - rect.left;
    // The area starts EDGE_HIT before the box: near an edge trims, the
    // middle (at least its middle third) slides.
    const w = x(box.outSec) - x(box.inSec);
    const inner = Math.min(EDGE_HIT, w / 3);
    const mode: Mode =
      local > EDGE_HIT + inner && local < EDGE_HIT + w - inner
        ? 'move'
        : Math.abs(local - EDGE_HIT) <= Math.abs(local - EDGE_HIT - w)
        ? 'start'
        : 'end';
    event.currentTarget.setPointerCapture(event.pointerId);
    const from = { inSec: box.inSec, outSec: box.outSec };
    setAddAt(null);
    onDragging?.(true);
    onScrub?.(edgeSec(from, mode));
    setDrag({
      mode,
      startX: event.clientX,
      from,
      pointerId: event.pointerId,
      live: from,
      stop: 0,
    });
  };
  const onMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const d = (event.clientX - drag.startX) / pps;
    const next = step(drag.from, drag.mode, d);
    if (
      next.span.inSec !== drag.live.inSec ||
      next.span.outSec !== drag.live.outSec
    ) {
      onScrub?.(edgeSec(next.span, drag.mode));
    }
    setDrag({ ...drag, live: next.span, stop: next.side });
  };
  const onUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { live, from } = drag;
    setDrag(null);
    onDragging?.(false);
    if (box && (live.inSec !== from.inSec || live.outSec !== from.outSec)) {
      onSpan(box.id, live);
    }
  };

  /** ← → on an edge (whole steps) or the middle (0.1 s, ⇧ 1 s). */
  const onKey = (event: KeyboardEvent<HTMLDivElement>, mode: Mode): void => {
    if (!box) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onDelete(box.id);
      return;
    }
    const dir =
      event.key === 'ArrowLeft' || event.key === 'ArrowDown'
        ? -1
        : event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? 1
        : 0;
    if (dir === 0) return;
    event.preventDefault();
    const by =
      mode === 'move'
        ? dir * (event.shiftKey ? 1 : SLIDE_STEP_SEC)
        : dir * stepSec;
    const next = step(box, mode, by).span;
    if (next.inSec !== box.inSec || next.outSec !== box.outSec) {
      onScrub?.(edgeSec(next, mode));
      onSpan(box.id, next);
    }
  };

  // A press on the film between parts scrubs the playhead while held.
  const seek = useRef<{
    pointerId: number;
    startX: number;
    moved: boolean;
  } | null>(null);
  const laneSec = (event: {
    clientX: number;
    currentTarget: HTMLDivElement;
  }): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.min(Math.max(0, (event.clientX - rect.left) / pps), sourceSec);
  };
  const onLaneDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || event.button !== 0 || !onSeek)
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    seek.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      moved: false,
    };
    onSeek(laneSec(event));
  };
  const onLaneMove = (event: PointerEvent<HTMLDivElement>): void => {
    const s = seek.current;
    if (!s || s.pointerId !== event.pointerId) return;
    if (Math.abs(event.clientX - s.startX) > 3) s.moved = true;
    onSeek?.(laneSec(event));
  };
  const onLaneUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (seek.current?.pointerId !== event.pointerId) return;
    // A drag only scrubs; a plain click also offers "Add part here".
    if (!seek.current.moved) seek.current = null;
  };

  /** A click on the video between boxes offers "Add part here". */
  const onLaneClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (seek.current?.moved) {
      seek.current = null;
      return;
    }
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const sec = Math.min(
      Math.max(0, (event.clientX - rect.left) / pps),
      sourceSec,
    );
    setAddAt(a => (a === null ? Math.round(sec * 10) / 10 : null));
  };

  const spanStyle = (a: Span) => ({
    left: x(a.inSec) + INSET,
    width: Math.max(8, x(a.outSec) - x(a.inSec) - 2 * INSET),
  });

  // Frames: fixed-width slots, each the nearest still (cropped, not stretched).
  const slots = Math.max(1, Math.ceil(stripW / FRAME_W));
  const stillFor = (k: number): string | null | undefined =>
    stills[
      Math.min(stills.length - 1, Math.floor((k * stills.length) / slots))
    ];

  // Tab order follows the video: boxes and spares left to right.
  const items = [
    ...boxes.map(b => ({ kind: 'box' as const, at: b.inSec, b })),
    ...spares.map(s => ({ kind: 'spare' as const, at: s.inSec, s })),
  ].sort((a, b) => a.at - b.at);

  const live = drag?.live ?? box;
  const kept = shown ? shown.outSec - shown.inSec : 0;
  const keptBeats = Math.max(1, Math.round(kept / stepSec));

  const selected = (b: TrimBox): ReactElement => {
    const span = live ?? b;
    const w = x(span.outSec) - x(span.inSec);
    const inner = Math.min(EDGE_HIT, w / 3);
    const slider = (mode: Mode) => ({
      role: 'slider',
      tabIndex: 0,
      'aria-valuemin': Math.round(bounds.lo * 10) / 10,
      'aria-valuemax': Math.round(bounds.hi * 10) / 10,
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => onKey(e, mode),
    });
    return (
      <div
        key={b.id}
        className={styles.sel}
        data-stop={stop === 0 ? undefined : stop < 0 ? 'start' : 'end'}
        data-dragging={drag ? drag.mode : undefined}
        style={{ left: x(span.inSec) - EDGE_HIT, width: w + 2 * EDGE_HIT }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <span className={styles.frame} aria-hidden="true">
          <span className={`${styles.tag} ${styles.tagSelected}`}>{b.n}</span>
        </span>
        <div
          {...slider('start')}
          className={`${styles.hit} ${styles.hitStart}`}
          style={{ width: EDGE_HIT + inner }}
          aria-label={t.edgeLabel('start')}
          aria-valuenow={Math.round(span.inSec * 10) / 10}
          aria-valuetext={t.seconds(sec1(span.inSec))}
        >
          <span className={`${styles.tab} ${styles.tabStart}`}>
            <span className={styles.grip} />
          </span>
        </div>
        <div
          {...slider('move')}
          ref={middle}
          className={`${styles.hit} ${styles.hitMove}`}
          style={{ left: EDGE_HIT + inner, right: EDGE_HIT + inner }}
          aria-label={`${t.boxLabel(
            b.n,
            sec1(span.inSec),
            sec1(span.outSec),
          )}. ${t.slideLabel}`}
          aria-valuenow={Math.round(span.inSec * 10) / 10}
          aria-valuetext={t.seconds(sec1(span.inSec))}
        />
        <div
          {...slider('end')}
          className={`${styles.hit} ${styles.hitEnd}`}
          style={{ width: EDGE_HIT + inner }}
          aria-label={t.edgeLabel('end')}
          aria-valuenow={Math.round(span.outSec * 10) / 10}
          aria-valuetext={t.seconds(sec1(span.outSec))}
        >
          <span className={`${styles.tab} ${styles.tabEnd}`}>
            <span className={styles.grip} />
          </span>
        </div>
      </div>
    );
  };

  return (
    <section className={styles.trim} aria-label={t.stripLabel}>
      <header className={styles.head}>
        <div>
          <h2 className={styles.title}>{title}</h2>
          <p className={styles.hint}>{spare ? t.spareHint : t.stripHint}</p>
        </div>
      </header>

      <div ref={scroller} className={styles.scroller}>
        <div
          className={styles.lane}
          style={{ width: stripW }}
          onClick={onLaneClick}
          onPointerDown={onLaneDown}
          onPointerMove={onLaneMove}
          onPointerUp={onLaneUp}
          onPointerCancel={onLaneUp}
        >
          <div className={styles.strip} aria-hidden="true">
            {Array.from({ length: slots }, (_, k) => {
              const src = stillFor(k);
              return (
                <span
                  key={k}
                  className={styles.slot}
                  style={{
                    left: k * FRAME_W,
                    backgroundImage: src ? `url("${src}")` : undefined,
                  }}
                />
              );
            })}
            {live ? (
              <>
                <span
                  className={styles.dim}
                  style={{ left: 0, width: Math.max(0, x(live.inSec)) }}
                />
                <span
                  className={styles.dim}
                  style={{ left: x(live.outSec), right: 0 }}
                />
              </>
            ) : (
              <span className={styles.dim} style={{ left: 0, right: 0 }} />
            )}
          </div>

          {headSec !== null && headSec !== undefined ? (
            <span
              className={styles.playhead}
              style={{ left: x(headSec) }}
              aria-hidden="true"
            />
          ) : null}

          {best ? (
            <span className={styles.best} style={spanStyle(best)}>
              <span className={styles.bestTag}>{t.bestTag}</span>
            </span>
          ) : null}

          {items.map(item =>
            item.kind === 'spare' ? (
              <button
                key={item.s.id}
                type="button"
                className={styles.box}
                data-kind="spare"
                data-selected={item.s.id === selectedId || undefined}
                style={spanStyle(item.s)}
                aria-label={t.spareLabel(
                  sec1(item.s.inSec),
                  sec1(item.s.outSec),
                )}
                aria-pressed={item.s.id === selectedId}
                onClick={e => pick(item.s.id, e.detail === 0)}
              >
                <span className={`${styles.tag} ${styles.tagSpare}`}>
                  <Icon name="plus" size={10} />
                </span>
              </button>
            ) : item.b.id === selectedId ? (
              selected(item.b)
            ) : (
              <button
                key={item.b.id}
                type="button"
                className={styles.box}
                data-kind={item.b.user ? 'yours' : 'box'}
                style={spanStyle(item.b)}
                aria-label={t.boxLabel(
                  item.b.n,
                  sec1(item.b.inSec),
                  sec1(item.b.outSec),
                )}
                onClick={e => pick(item.b.id, e.detail === 0)}
              >
                <span className={styles.tag}>{item.b.n}</span>
              </button>
            ),
          )}

          {addAt !== null ? (
            <button
              type="button"
              className={styles.addHere}
              style={{ left: x(addAt) }}
              // Opened by a click: take the focus so Esc / Enter work.
              ref={el => el?.focus({ preventScroll: true })}
              onClick={() => {
                setAddAt(null);
                onAddAt(addAt);
              }}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setAddAt(null);
                }
              }}
              onBlur={() => setAddAt(null)}
            >
              <Icon name="plus" size={14} />
              {t.addHere}
            </button>
          ) : null}
        </div>
        <div
          className={styles.ruler}
          style={{ width: stripW }}
          aria-hidden="true"
        >
          {marks.map(m => (
            <span key={m.sec} style={{ left: x(m.sec) }}>
              {m.label}
            </span>
          ))}
        </div>
      </div>

      <div className={styles.foot}>
        <div className={styles.actions}>
          {box ? (
            <button
              type="button"
              className={styles.find}
              aria-keyshortcuts="B"
              title={t.findHint}
              onClick={onFind}
            >
              <Icon name="pulse" size={16} />
              {t.find}
              <kbd aria-hidden="true">
                {shortcutLabel(shortcutOf('bestPart'))}
              </kbd>
            </button>
          ) : null}
          {box ? (
            <button
              type="button"
              className={`${styles.quiet} ${styles.danger}`}
              aria-label={t.deleteLabel(box.n)}
              onClick={() => onDelete(box.id)}
            >
              <Icon name="trash" size={16} />
              {t.delete}
            </button>
          ) : null}
          {spare ? (
            <button
              type="button"
              className={styles.add}
              onClick={() => onAdd(spare.id)}
            >
              <Icon name="plus" size={16} />
              {t.add}
            </button>
          ) : null}
        </div>
        {shown ? (
          <dl className={styles.readout}>
            <div>
              <dt>{t.start}</dt>
              <dd>
                {sec1(shown.inSec)}
                <small> s</small>
              </dd>
            </div>
            <div>
              <dt>
                {beats && box
                  ? `${t.keptLabel} · ${t.beats(keptBeats)}`
                  : t.keptLabel}
              </dt>
              <dd className={styles.keptNumber}>
                {sec1(kept)}
                <small> s</small>
              </dd>
            </div>
            <div>
              <dt>{t.end}</dt>
              <dd>
                {sec1(shown.outSec)}
                <small> s</small>
              </dd>
            </div>
          </dl>
        ) : (
          <span />
        )}
        <button
          type="button"
          className={`${styles.quiet} ${styles.link} ${styles.end}`}
          onClick={onAllBest}
        >
          {t.allBest}
          <Icon name="chevron" size={14} />
        </button>
      </div>
    </section>
  );
}

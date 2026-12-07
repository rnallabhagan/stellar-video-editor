import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
} from '../../temporary/router';
import { getTrack } from 'stellar-core/catalog/music/tracks';
import {
  dropPart,
  keepPart,
  leftOutReason,
  otherPart,
  partsChanged,
  sourcesOf,
  startParts,
  stepPart,
  videoOrder,
  type PartsDraft,
} from 'stellar-core/editing/bestParts';
import { editLengthSec } from 'stellar-core/engine/edit';
import { aspectRatio } from 'stellar-core/engine/frame';
import { chipsOf, type MomentChip } from 'stellar-core/engine/moments';
import { forNative } from 'stellar-core/engine/native';
import { PRESETS } from 'stellar-core/engine/presets';
import { gridFor } from 'stellar-core/engine/trim';
import type { Timeline, TimelineClip } from 'stellar-core/types/timeline';
import { formatDuration } from 'stellar-core/utils/format';
import { useStore } from 'zustand';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import { Icon, type IconName } from '../../ui/Icon';
import page from '../../ui/page.module.css';
import { useToast } from '../../ui/Toast';
import { TopBar } from '../../ui/TopBar';
import { Button } from '../../ui/Button';
import { clipTitle } from '../making-video/makingRows';
import { EditorTopBar } from '../edit-video/EditorTopBar';
import { keyBelongsToTarget } from '../edit-video/editorKeys';
import { clockText } from '../edit-video/editTime';
import type { BarMenu } from '../edit-video/MenuBar';
import { useEditPlayer } from '../edit-video/useEditPlayer';
import { useFileNames, useStills } from '../edit-video/useEditMedia';
import { useOpenEdit } from '../edit-video/useOpenEdit';
import { PART_FRAMES, PartCard } from './PartCard';
import styles from './BestPartsScreen.module.css';

const t = strings.edit.parts;
const STILL_WIDTH = 160;

const CHIP_ICON: Record<MomentChip, IconName> = {
  motion: 'motion',
  audio: 'wave',
  faces: 'face',
  sharp: 'aperture',
  scenic: 'mountain',
};

/** A draft and its own Undo / Redo (Update edit makes it one step). */
type Drafting = {
  draft: PartsDraft;
  past: PartsDraft[];
  future: PartsDraft[];
};

/**
 * Best parts (web design 08): every part Stellar found in each video and
 * why. All videos in a list on the left; the chosen part playing on the
 * right with its reasons, Keep / Drop and Try another part. Changes are a
 * draft (⌘Z undoes them here) until Update edit, one Undo step in the
 * editor; leaving another way changes nothing.
 */
export function BestPartsScreen(): ReactElement {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const services = useServices();
  const { edit, history } = services;
  const open = useOpenEdit(id);
  const [toast, showToast] = useToast();

  const timeline = useStore(edit, s => s.timeline);
  const signals = useStore(edit, s => s.signals);
  const presetId = useStore(edit, s => s.preset);
  const target = useStore(edit, s => s.targetDurationSec);
  const mode = useStore(edit, s => s.mode);
  // Standard never ranks by faces, even with an Advanced edit's data loaded.
  const editingMode = useStore(services.editingMode, s => s.mode);
  const preset = PRESETS[presetId];
  const ready = open.status === 'ready' && timeline !== null;
  const track = getTrack(timeline?.music.trackId ?? '');
  const musicStart = timeline?.music.startSec ?? 0;
  const free = mode === 'long' || timeline?.snapToBeat === false;
  const grid = useMemo(
    () => gridFor(track, musicStart, free),
    [track, musicStart, free],
  );
  const order = useMemo(
    () => videoOrder(signals, timeline?.clips ?? []),
    [signals, timeline],
  );

  // The draft starts from the edit once it is open (the clip picked in the
  // editor stays selected).
  const [drafting, setDrafting] = useState<Drafting | null>(null);
  const [tried, setTried] = useState<
    Record<string, { inSec: number; outSec: number }[]>
  >({});
  if (ready && timeline && drafting === null) {
    const picked = (location.state as { clipId?: string } | null)?.clipId;
    setDrafting({
      draft: startParts(
        timeline.clips,
        signals,
        preset,
        grid,
        picked,
        editingMode,
      ),
      past: [],
      future: [],
    });
  }
  const draft = drafting?.draft ?? null;
  const step = (next: PartsDraft): void =>
    setDrafting(d =>
      d ? { draft: next, past: [...d.past, d.draft], future: [] } : d,
    );
  const select = (selected: string): void =>
    setDrafting(d => (d ? { ...d, draft: { ...d.draft, selected } } : d));
  const undo = (): void =>
    setDrafting(d => {
      const last = d?.past[d.past.length - 1];
      if (!d || !last) return d;
      return {
        draft: last,
        past: d.past.slice(0, -1),
        future: [d.draft, ...d.future],
      };
    });
  const redo = (): void =>
    setDrafting(d => {
      const next = d?.future[0];
      if (!d || !next) return d;
      return {
        draft: next,
        past: [...d.past, d.draft],
        future: d.future.slice(1),
      };
    });

  const sources = useMemo(
    () => (draft ? sourcesOf(draft, order, signals) : []),
    [draft, order, signals],
  );
  const names = useFileNames(order);
  const nameOf = (uri: string): string => {
    const name = names.get(uri);
    return name
      ? clipTitle(name)
      : strings.edit.bin.clipName(order.indexOf(uri) + 1);
  };
  const stillRequests = sources.flatMap(s =>
    Array.from({ length: PART_FRAMES }, (_, i) => ({
      uri: s.uri,
      sec: ((i + 0.5) * s.durationSec) / PART_FRAMES,
    })),
  );
  const stills = useStills(stillRequests, STILL_WIDTH);

  // The selected part.
  const keptPart = draft
    ? draft.clips.findIndex(c => c.id === draft.selected)
    : -1;
  const spare = draft?.spares.find(s => s.id === draft.selected) ?? null;
  const part = keptPart >= 0 && draft ? draft.clips[keptPart] : spare;
  const partSource = part ? sources.find(s => s.uri === part.uri) : undefined;

  // The part alone with its own sound (no music, text or transition).
  const preview = useMemo((): Timeline | null => {
    if (!timeline || !part) return null;
    // A kept part plays as it is in the edit (its framing, look, speed);
    // a left-out one borrows the framing of its video's part in the edit.
    const own = draft?.clips.find(c => c.id === part.id);
    const sibling = draft?.clips.find(c => c.uri === part.uri);
    const lone: TimelineClip = own
      ? { ...own }
      : {
          id: part.id,
          uri: part.uri,
          inSec: part.inSec,
          outSec: part.outSec,
          reasons: [],
          score: 0,
          sourceDurationSec: partSource?.durationSec,
          ...(sibling?.fit ? { fit: sibling.fit } : {}),
          ...(sibling?.focus ? { focus: sibling.focus } : {}),
          ...(sibling?.rotation ? { rotation: sibling.rotation } : {}),
        };
    delete lone.transitionOut;
    delete lone.effects;
    return forNative(
      {
        ...timeline,
        clips: [lone],
        overlays: [],
        fadeOutSec: 0,
        keepOriginalAudio: true,
        music: { ...timeline.music, off: true },
      },
      [],
    );
    // A new part (id and span) is a new preview; nothing else is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part?.id, part?.inSec, part?.outSec, timeline?.aspect]);
  const host = useRef<HTMLDivElement>(null);
  const player = useEditPlayer({
    host,
    timeline: preview,
    makePlayer: services.makePlayer,
    autoplay: false,
  });

  const back = (): void => void navigate(`/edit/${id}`);
  const keep = (): void => {
    if (!draft || !spare) return;
    const next = keepPart(draft, spare.id, grid, order);
    if (next) step(next);
  };
  const drop = (): void => {
    if (!draft || keptPart < 0) return;
    const next = dropPart(draft, draft.selected, grid);
    if (next === 'last') showToast(t.lastPart);
    else if (next) step(next);
  };
  const another = (): void => {
    if (!draft || !part) return;
    if (!signals.some(s => s.uri === part.uri)) {
      showToast(t.noSignals);
      return;
    }
    const next = otherPart(
      draft,
      signals,
      preset,
      grid,
      tried[part.uri] ?? [],
      editingMode,
    );
    if (!next) {
      showToast(t.noOther);
      return;
    }
    setTried(all => ({ ...all, [part.uri]: next.tried }));
    step(next.draft);
  };
  const update = (): void => {
    if (draft && timeline && partsChanged(draft, timeline.clips)) {
      const clips = draft.clips;
      history
        .getState()
        .change(() => edit.getState().applyClips(clips), '', Date.now(), {
          action: 'bestParts',
        });
    }
    back();
  };

  // Keys (design 08): ↑ ↓ parts across all videos, ↵ keep, ⌫ drop,
  // A another, Space plays, ⌘Z / ⇧⌘Z the draft's Undo, Esc back.
  const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !draft) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod || event.altKey) return;
    if (keyBelongsToTarget(event.target, event)) return;
    const inButton =
      event.target instanceof Element && event.target.closest('button');
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown':
        select(
          stepPart(sources, draft.selected, event.key === 'ArrowUp' ? -1 : 1),
        );
        break;
      case 'Enter':
        if (inButton) return;
        keep();
        break;
      case 'Backspace':
      case 'Delete':
        drop();
        break;
      case 'a':
      case 'A':
        another();
        break;
      case ' ':
        if (inButton) return;
        if (!event.repeat) player.toggle();
        break;
      case 'Escape':
        back();
        break;
      default:
        return;
    }
    event.preventDefault();
  };
  const keyRef = useRef(onKey);
  useLayoutEffect(() => {
    keyRef.current = onKey;
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => keyRef.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  if (open.status === 'notFound' || open.status === 'failed') {
    return (
      <>
        <TopBar />
        <div className={page.page}>
          <h1 className={page.title}>
            {open.status === 'notFound'
              ? strings.edit.notFound
              : strings.edit.openFailed}
          </h1>
          <Link to="/" className={page.link}>
            {strings.edit.backHome}
            <Icon name="arrow" size={18} />
          </Link>
        </div>
      </>
    );
  }

  const aspect = timeline?.aspect ?? '9:16';
  const menus: BarMenu[] = [
    {
      id: 'file',
      label: strings.edit.menus.file,
      items: [
        {
          id: 'back',
          label: t.back,
          icon: 'back',
          shortcut: 'Esc',
          onSelect: back,
        },
        {
          id: 'home',
          label: strings.edit.menus.backHome,
          icon: 'back',
          separated: true,
          onSelect: () => void navigate('/'),
        },
      ],
    },
    {
      id: 'edit',
      label: strings.edit.menus.edit,
      items: [
        {
          id: 'undo',
          label: strings.edit.menus.undo(null),
          icon: 'undo',
          shortcut: '⌘Z',
          disabled: !drafting?.past.length,
          onSelect: undo,
        },
        {
          id: 'redo',
          label: strings.edit.menus.redo(null),
          icon: 'redo',
          shortcut: '⇧⌘Z',
          disabled: !drafting?.future.length,
          onSelect: redo,
        },
      ],
    },
  ];

  const chips = part ? chipsOf(part.reasons) : [];
  const leftOut =
    spare && timeline
      ? leftOutReason(spare, sources, signals, target, preset, editingMode)
      : null;
  const heading =
    keptPart >= 0 && part
      ? (part as TimelineClip).origin === 'user'
        ? t.movedByYou
        : t.inEdit
      : t.leftOut;
  const why =
    leftOut === 'full'
      ? t.leftOutWhy.full(target)
      : leftOut === 'share'
      ? t.leftOutWhy.share
      : leftOut === 'dropped'
      ? t.leftOutWhy.dropped
      : chips.length > 0
      ? chips.map(c => t.why[c]).join(' ')
      : t.noReasons;

  return (
    <div
      className={styles.screen}
      style={{ '--ratio': aspectRatio(aspect) } as CSSProperties}
    >
      <EditorTopBar
        title={t.title}
        aspect={aspect}
        lengthText={
          mode === 'long'
            ? formatDuration(editLengthSec(timeline?.clips ?? []))
            : strings.edit.settings.lengthValue(target)
        }
        settingsOpen={false}
        onSettings={back}
        canUndo={(drafting?.past.length ?? 0) > 0}
        canRedo={(drafting?.future.length ?? 0) > 0}
        onUndo={undo}
        onRedo={redo}
        undoLabel={strings.edit.menus.undo(null)}
        redoLabel={strings.edit.menus.redo(null)}
        menus={menus}
        canExport={false}
        exportHidden
        onExport={() => undefined}
      />

      <main className={styles.list} aria-label={t.list}>
        <p className={styles.intro}>{t.intro}</p>
        {!draft ? (
          <p className={styles.intro} role="status">
            {strings.edit.opening(open.title)}
          </p>
        ) : (
          sources.map(source => (
            <PartCard
              key={source.uri}
              source={source}
              name={nameOf(source.uri)}
              stills={Array.from({ length: PART_FRAMES }, (_, i) =>
                stills.srcOf(
                  stillRequests[sources.indexOf(source) * PART_FRAMES + i],
                ),
              )}
              selected={draft.selected}
              onSelect={select}
            />
          ))
        )}
      </main>

      <aside className={styles.detail} aria-label={heading}>
        <div className={`theme-viewer ${styles.viewer}`}>
          <div className={styles.frame}>
            <div ref={host} className={styles.canvas} />
            {part && !player.playing ? (
              <div className={styles.paused}>
                <button
                  type="button"
                  className={styles.play}
                  aria-label={strings.edit.viewer.play}
                  aria-keyshortcuts="Space"
                  disabled={player.status !== 'ready'}
                  onClick={player.toggle}
                >
                  <Icon name="play" size={18} />
                </button>
                <span className={styles.range}>
                  {t.range(clockText(part.inSec), clockText(part.outSec))}
                </span>
              </div>
            ) : part ? (
              <button
                type="button"
                className={styles.pauseArea}
                aria-label={strings.edit.viewer.pause}
                onClick={player.toggle}
              />
            ) : null}
          </div>
        </div>

        {part && draft ? (
          <div className={styles.info}>
            <p className={styles.kicker}>
              {keptPart >= 0
                ? t.part(keptPart + 1, nameOf(part.uri))
                : t.leftOutOf(nameOf(part.uri))}
            </p>
            <h2 className={styles.heading}>{heading}</h2>
            {chips.length > 0 ? (
              <ul className={styles.chips}>
                {chips.map(c => (
                  <li key={c} className={styles.chip}>
                    <Icon name={CHIP_ICON[c]} size={16} />
                    {t.chips[c]}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className={styles.why}>{why}</p>
            <div
              className={styles.keepDrop}
              role="radiogroup"
              aria-label={t.keepOrDrop}
            >
              <button
                type="button"
                role="radio"
                aria-checked={keptPart >= 0}
                aria-keyshortcuts="Enter"
                className={styles.choice}
                onClick={keep}
              >
                {t.keep}
                <kbd aria-hidden="true">↵</kbd>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={keptPart < 0}
                aria-keyshortcuts="Backspace"
                className={styles.choice}
                onClick={drop}
              >
                {t.drop}
                <kbd aria-hidden="true">⌫</kbd>
              </button>
            </div>
            <button
              type="button"
              className={styles.other}
              aria-keyshortcuts="A"
              onClick={another}
            >
              <Icon name="swap" size={18} />
              {t.other}
            </button>
            <p className={styles.keys}>{t.keys}</p>
          </div>
        ) : (
          <div className={styles.info} />
        )}

        <footer className={styles.foot}>
          <div>
            <p className={styles.count}>
              <span className={styles.mono}>{draft?.clips.length ?? 0}</span>{' '}
              {t.count(draft?.clips.length ?? 0)} ·{' '}
              <span className={styles.mono}>
                {formatDuration(editLengthSec(draft?.clips ?? []))}
              </span>
            </p>
            <p className={styles.hint}>{t.footerHint}</p>
          </div>
          <Button variant="primary" onClick={update} disabled={!draft}>
            {t.update}
          </Button>
        </footer>
      </aside>
      {toast}
    </div>
  );
}

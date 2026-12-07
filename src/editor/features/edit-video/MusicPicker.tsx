import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { useStore } from 'zustand';
import { TRACKS, getTrack } from 'stellar-core/catalog/music/tracks';
import { musicStartOf } from 'stellar-core/engine/beats';
import { beatsAreSure, type Track } from 'stellar-core/types/music';
import { formatDuration } from 'stellar-core/utils/format';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import styles from './MusicPicker.module.css';
import { useTrackPreview } from './useTrackPreview';

const t = strings.edit.musicPicker;
const meta = strings.edit.settings.trackMeta;

/** A start point is committed this long after the slider stops moving. */
const START_SETTLE_MS = 400;

/**
 * The Music lane's picker. The host's songs ("Your music", with From your
 * library… when the host has a picker) come first, then the editor's
 * own tracks. Picking one re-cuts the edit at once (one Undo step); ▶
 * plays a preview from where the edit would start, one at a time. A host
 * song can be started elsewhere (Start at); one without a steady beat is
 * cut freely, and the picker says so.
 */
export function MusicPicker({
  trackId,
  onTrack,
  onClose,
}: {
  /** The edit's track, or null when it has no music. */
  trackId: string | null;
  onTrack: (trackId: string) => void;
  onClose: () => void;
}): ReactElement {
  const { hostMusic, requestMusic, commands, hostPick } = useServices();
  const yours = useStore(hostMusic.store, s => s.tracks);
  // The host's picker is open: this dialog steps aside so it can be used.
  const picking = useStore(hostPick, s => s.active !== null);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const { playing, toggle: preview } = useTrackPreview();
  const all: readonly Track[] = [...yours, ...TRACKS];
  const current = Math.max(
    0,
    all.findIndex(tr => tr.id === trackId),
  );
  const chosen = trackId === null ? null : getTrack(trackId);
  const chosenIsHost = chosen?.source === 'host' && chosen.id === trackId;

  // Reading a song from the host: its progress, and how to stop it.
  const [reading, setReading] = useState<number | null>(null);
  const stopReading = useRef<AbortController | null>(null);
  useEffect(() => () => stopReading.current?.abort(), []);

  const fromLibrary = (): void => {
    if (!requestMusic || reading !== null) return;
    const stop = new AbortController();
    stopReading.current = stop;
    setReading(0);
    void requestMusic({
      signal: stop.signal,
      onProgress: f => setReading(Math.round(f * 100)),
    })
      .then(track => {
        if (track && !stop.signal.aborted) onTrack(track.id);
      })
      .finally(() => {
        if (stopReading.current === stop) {
          stopReading.current = null;
          setReading(null);
        }
      });
  };

  const onKey = (event: KeyboardEvent, index: number): void => {
    const step =
      event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + all.length) % all.length;
    radios.current[next]?.focus();
    onTrack(all[next].id);
  };

  const row = (tr: Track, i: number): ReactElement => {
    const on = tr.id === trackId;
    const sounding = playing === tr.id;
    const line =
      tr.source === 'host'
        ? t.songMeta(tr.artist, beatsAreSure(tr) ? Math.round(tr.bpm) : null)
        : meta(
            tr.credit?.artist ?? '',
            tr.credit?.license ?? '',
            Math.round(tr.bpm),
          );
    return (
      <div key={tr.id} className={styles.row} data-on={on || undefined}>
        <button
          type="button"
          className={styles.play}
          aria-label={sounding ? t.stop(tr.title) : t.play(tr.title)}
          aria-pressed={sounding}
          onClick={() => preview(tr.id)}
        >
          <Icon name={sounding ? 'pause' : 'play'} size={16} />
        </button>
        <button
          ref={el => {
            radios.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={on}
          tabIndex={i === current ? 0 : -1}
          className={styles.choice}
          onClick={() => onTrack(tr.id)}
          onKeyDown={e => onKey(e, i)}
        >
          <span className={styles.text}>
            <span className={styles.name}>{tr.title}</span>
            <span className={styles.meta}>{line}</span>
          </span>
          {on ? <Icon name="check" size={18} className={styles.check} /> : null}
        </button>
      </div>
    );
  };

  const sections = yours.length > 0 || requestMusic !== null;
  return (
    <Dialog
      title={t.title}
      description={t.description}
      onClose={onClose}
      stepAside={picking}
    >
      {requestMusic ? (
        <div className={styles.library}>
          {reading === null ? (
            <Button onClick={fromLibrary}>{t.fromLibrary}</Button>
          ) : (
            <>
              <span role="status" className={styles.reading}>
                {t.reading(reading)}
              </span>
              <Button onClick={() => stopReading.current?.abort()}>
                {t.cancelReading}
              </Button>
            </>
          )}
        </div>
      ) : null}
      <div role="radiogroup" aria-label={t.list} className={styles.list}>
        {yours.length > 0 ? (
          <div role="presentation" className={styles.heading}>
            {t.yours}
          </div>
        ) : null}
        {yours.map((tr, i) => row(tr, i))}
        {sections ? (
          <div role="presentation" className={styles.heading}>
            {t.bundled}
          </div>
        ) : null}
        {TRACKS.map((tr, i) => row(tr, yours.length + i))}
      </div>
      {chosenIsHost && chosen ? (
        <SongStart
          key={chosen.id}
          track={chosen}
          onStart={sec => {
            hostMusic.setStart(chosen.id, sec);
            commands.restartMusic();
          }}
        />
      ) : null}
      {chosen && chosenIsHost && !beatsAreSure(chosen) ? (
        <p role="status" className={styles.notice}>
          {t.freeCuts}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button variant="primary" onClick={onClose}>
          {t.done}
        </Button>
      </div>
    </Dialog>
  );
}

/** Start at: where in a host song the edit begins. */
function SongStart({
  track,
  onStart,
}: {
  track: Track;
  onStart: (sec: number) => void;
}): ReactElement {
  const [value, setValue] = useState(() => musicStartOf(track));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const max = Math.max(0, Math.floor(track.durationSec - 5));
  return (
    <label className={styles.start}>
      <span>{t.startAt}</span>
      <input
        type="range"
        min={0}
        max={max}
        step={1}
        value={Math.round(value)}
        aria-valuetext={t.startAtValue(formatDuration(value))}
        onChange={e => {
          const sec = Number(e.target.value);
          setValue(sec);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => onStart(sec), START_SETTLE_MS);
        }}
      />
      <span className={styles.startTime}>{formatDuration(value)}</span>
    </label>
  );
}

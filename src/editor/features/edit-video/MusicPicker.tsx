import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { TRACKS } from 'stellar-core/catalog/music/tracks';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import styles from './MusicPicker.module.css';
import { useTrackPreview } from './useTrackPreview';

const t = strings.edit.musicPicker;
const meta = strings.edit.settings.trackMeta;

/**
 * The Music lane's picker: the same tracks as Video settings. Picking one
 * re-cuts the edit at once (one Undo step); ▶ plays a preview of a track
 * from its first downbeat, one at a time.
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
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const { playing, toggle: preview } = useTrackPreview();
  const current = Math.max(
    0,
    TRACKS.findIndex(tr => tr.id === trackId),
  );

  const onKey = (event: KeyboardEvent, index: number): void => {
    const step =
      event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + TRACKS.length) % TRACKS.length;
    radios.current[next]?.focus();
    onTrack(TRACKS[next].id);
  };

  return (
    <Dialog title={t.title} description={t.description} onClose={onClose}>
      <div role="radiogroup" aria-label={t.list} className={styles.list}>
        {TRACKS.map((tr, i) => {
          const on = tr.id === trackId;
          const sounding = playing === tr.id;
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
                  <span className={styles.meta}>
                    {meta(
                      tr.credit?.artist ?? '',
                      tr.credit?.license ?? '',
                      Math.round(tr.bpm),
                    )}
                  </span>
                </span>
                {on ? (
                  <Icon name="check" size={18} className={styles.check} />
                ) : null}
              </button>
            </div>
          );
        })}
      </div>
      <div className="dialog-actions">
        <Button variant="primary" onClick={onClose}>
          {t.done}
        </Button>
      </div>
    </Dialog>
  );
}

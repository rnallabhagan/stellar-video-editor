import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { getTrack } from 'stellar-core/catalog/music/tracks';
import { forNative } from 'stellar-core/engine/native';
import type { ClipSignals } from 'stellar-core/types/signals';
import type { Timeline } from 'stellar-core/types/timeline';
import {
  formatMegabytes,
  type ExportHeight,
} from 'stellar-core/utils/exportSize';
import { formatDuration } from 'stellar-core/utils/format';
import { editLengthSec } from 'stellar-core/engine/edit';
import { errorCodeOf, exportEdit, type ExportFile } from 'stellar-media-web';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import styles from './ExportDialog.module.css';

const t = strings.edit.exportDialog;
/** Wall-clock ms (outside render: elapsed and time left while saving). */
const clockNow = (): number => Date.now();
const heightText = (h: ExportHeight): string => (h === 2160 ? '4K' : `${h}p`);

type State =
  | { kind: 'settings' }
  | { kind: 'saving'; progress: number; startedAt: number; editSec: number }
  | {
      kind: 'failed';
      at: number;
      noEncoder: boolean;
      /** Nothing moved for a while (the watchdog stopped it). */
      stalled: boolean;
      height: ExportHeight;
    }
  | { kind: 'saved'; name: string; bytes: number };

type SaveHandle = {
  createWritable: () => Promise<ExportFile>;
  getFile: () => Promise<File>;
};
type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<SaveHandle>;

/**
 * Without the save dialog: a file in the browser's own private storage
 * (OPFS) to stream into, handed over as a download, then removed. Keeps a
 * long edit out of memory where createWritable exists; null elsewhere (the
 * export then makes a Blob).
 */
async function scratchFile(): Promise<{
  handle: SaveHandle;
  remove: () => void;
} | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const name = `export-${Date.now()}.mp4`;
    const handle = (await root.getFileHandle(name, {
      create: true,
    })) as unknown as SaveHandle;
    if (typeof handle.createWritable !== 'function') return null;
    return {
      handle,
      remove: () => void root.removeEntry(name).catch(() => undefined),
    };
  } catch {
    return null;
  }
}

/** A file name without characters file systems refuse. */
const safeName = (name: string): string =>
  name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Stellar edit';

/**
 * Export (web design 11): a dialog over the editor. Settings in one row,
 * the sound, the file name; Save video… asks where (the browser's save
 * dialog, else a download), then encodes in this browser with progress,
 * elapsed and time left. Failures say where the encoder stopped and offer
 * Try 720p after a 1080p failure.
 */
export function ExportDialog({
  title,
  timeline,
  signals,
  height,
  fps,
  onClose,
}: {
  title: string;
  timeline: Timeline;
  signals: readonly ClipSignals[];
  height: ExportHeight;
  fps: number;
  onClose: () => void;
}): ReactElement {
  const { resolveMediaFile } = useServices();
  const ids = useId();
  const [name, setName] = useState(title);
  const [state, setState] = useState<State>({ kind: 'settings' });
  const abort = useRef<AbortController | null>(null);
  // Now, for the clock under the progress (it moves even between frames).
  const [now, setNow] = useState(0);
  const lengthSec = editLengthSec(timeline.clips);
  const rate: 30 | 60 = fps >= 60 ? 60 : 30;
  const music = timeline.music.off ? null : getTrack(timeline.music.trackId);

  // The clock under the progress moves even between frames.
  useEffect(() => {
    if (state.kind !== 'saving') return;
    const timer = window.setInterval(() => setNow(clockNow()), 500);
    return () => window.clearInterval(timer);
  }, [state.kind]);
  useEffect(() => () => abort.current?.abort(), []);

  const save = async (at: ExportHeight): Promise<void> => {
    const fileName = `${safeName(name)}.mp4`;
    const picker = (window as Window & { showSaveFilePicker?: SavePicker })
      .showSaveFilePicker;
    let handle: SaveHandle | null = null;
    if (picker) {
      try {
        handle = await picker({
          suggestedName: fileName,
          types: [
            { description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } },
          ],
        });
      } catch {
        return; // the save dialog was closed: stay on the settings
      }
    }
    const controller = new AbortController();
    abort.current = controller;
    const startedAt = clockNow();
    setState({ kind: 'saving', progress: 0, startedAt, editSec: 0 });
    let reached = 0;
    const scratch = handle ? null : await scratchFile();
    try {
      // Straight into a file (the chosen one, else a private one that
      // becomes the download), so a long edit never sits in memory.
      const target = handle ?? scratch?.handle ?? null;
      const file = target ? await target.createWritable() : undefined;
      const blob = await exportEdit(forNative(timeline, signals), {
        height: at,
        fps: rate,
        resolveFile: resolveMediaFile,
        signal: controller.signal,
        file,
        onProgress: p => {
          reached = p.editSec;
          setState({ kind: 'saving', startedAt, ...p });
        },
      });
      if (handle) {
        const saved = await handle.getFile();
        setState({ kind: 'saved', name: fileName, bytes: saved.size });
        return;
      }
      const made = scratch ? await scratch.handle.getFile() : blob;
      if (!made) throw new Error('No file was made.');
      const url = URL.createObjectURL(made);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
        scratch?.remove();
      }, 60_000);
      setState({ kind: 'saved', name: fileName, bytes: made.size });
    } catch (error) {
      scratch?.remove();
      if (errorCodeOf(error) === 'E_CANCELLED') {
        setState({ kind: 'settings' });
        return;
      }
      setState({
        kind: 'failed',
        at: reached,
        height: at,
        noEncoder: errorCodeOf(error) === 'E_UNSUPPORTED_CODEC',
        stalled: errorCodeOf(error) === 'E_TIMEOUT',
      });
    } finally {
      abort.current = null;
    }
  };

  const close = (): void => {
    abort.current?.abort();
    onClose();
  };

  const body = (): ReactElement => {
    switch (state.kind) {
      case 'settings':
        return (
          <>
            <dl className={styles.rows}>
              <div className={styles.row}>
                <dt>{t.video}</dt>
                <dd>
                  {t.videoValue(heightText(height), rate, timeline.aspect)}
                </dd>
              </div>
              <div className={styles.row}>
                <dt>{t.sound}</dt>
                <dd>
                  {music
                    ? `${music.title} · ${music.credit?.artist ?? ''}`
                    : t.noMusic}
                </dd>
              </div>
            </dl>
            <label className={styles.label} htmlFor={`${ids}-name`}>
              {t.fileName}
            </label>
            <div className={styles.name}>
              <input
                id={`${ids}-name`}
                className={styles.field}
                value={name}
                autoFocus
                onChange={e => setName(e.currentTarget.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') void save(height);
                }}
              />
              <span className={styles.ext}>.mp4</span>
            </div>
            <p className={styles.note}>{t.note}</p>
            <div className="dialog-actions">
              <Button onClick={close}>{t.cancel}</Button>
              <Button variant="primary" onClick={() => void save(height)}>
                {t.save}
              </Button>
            </div>
          </>
        );
      case 'saving': {
        const elapsed = Math.max(0, (now - state.startedAt) / 1000);
        const left =
          state.progress > 0.02
            ? (elapsed * (1 - state.progress)) / state.progress
            : null;
        const pct = Math.floor(state.progress * 100);
        return (
          <>
            <p className={styles.percent} aria-live="polite">
              {pct} %
            </p>
            <div
              className={styles.rail}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-label={t.saving(`${safeName(name)}.mp4`)}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
            <p className={styles.savingName}>
              {t.saving(`${safeName(name)}.mp4`)}
            </p>
            <p className={styles.note}>{t.keepOpen}</p>
            <p className={styles.facts}>
              {t.elapsed(formatDuration(elapsed))}
              {left !== null ? ` · ${t.left(formatDuration(left))}` : ''}
              {` · ${heightText(height)} ${rate} fps`}
            </p>
            <div className="dialog-actions">
              <Button onClick={() => abort.current?.abort()}>{t.cancel}</Button>
            </div>
          </>
        );
      }
      case 'failed':
        return (
          <>
            <p className={styles.failTitle}>
              {t.failedTitle(heightText(state.height))}
            </p>
            <p className={styles.note}>
              {state.noEncoder
                ? t.noEncoder
                : state.stalled
                ? t.stalledBody(formatDuration(state.at))
                : t.failedBody(formatDuration(state.at))}
            </p>
            <div className="dialog-actions">
              {state.height > 720 && !state.noEncoder ? (
                <Button onClick={() => void save(720)}>{t.try720}</Button>
              ) : null}
              <Button variant="primary" onClick={() => void save(state.height)}>
                {t.tryAgain}
              </Button>
            </div>
          </>
        );
      case 'saved':
        return (
          <>
            <p className={styles.failTitle}>{t.savedTitle}</p>
            <p className={styles.note}>
              {t.savedBody(state.name, formatMegabytes(state.bytes))}
            </p>
            <div className="dialog-actions">
              <Button onClick={() => setState({ kind: 'settings' })}>
                {t.saveAgain}
              </Button>
              <Button variant="primary" onClick={onClose}>
                {t.done}
              </Button>
            </div>
          </>
        );
    }
  };

  return (
    <Dialog
      title={t.title}
      description={t.subtitle(title, formatDuration(lengthSec))}
      onClose={state.kind === 'saving' ? () => undefined : close}
    >
      {body()}
    </Dialog>
  );
}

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
import { outputSize } from 'stellar-core/engine/frame';
import { errorCodeOf, exportEdit, type MediaBlob } from 'stellar-media-web';
import { EditorError } from '../../../errors';
import type { EditorErrorCode } from '../../../types';
import { isBundled } from '../../host/assets';
import type { ExportResult } from '../../app/services';
import { useServices } from '../../app/servicesContext';
import { useLeaveWarning } from '../../platform/useLeaveWarning';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import styles from './ExportDialog.module.css';

const t = strings.edit.exportDialog;
/** Wall-clock ms (outside render: elapsed and time left while saving). */
const clockNow = (): number => Date.now();
const heightText = (h: ExportHeight): string => (h === 2160 ? '4K' : `${h}p`);
/**
 * The longest video exported: the MP4 is made in memory before the host
 * takes it, and phones run out of memory on longer ones.
 */
export const MAX_EXPORT_SEC = 10 * 60;

type State =
  | { kind: 'settings' }
  | { kind: 'saving'; progress: number; startedAt: number; editSec: number }
  | {
      kind: 'failed';
      at: number;
      why: FailedWhy;
      /** What went wrong, technically (shown small, for support). */
      detail: string;
      height: ExportHeight;
    }
  /** The video is made; the host is taking it (its onExport). */
  | { kind: 'finishing'; result: ExportResult }
  /** The host's onExport failed: the video is kept to try again. */
  | { kind: 'handoffFailed'; result: ExportResult }
  | { kind: 'saved'; name: string; bytes: number };

/**
 * Why an export failed: no encoder for H.264 or AAC; the watchdog stopped
 * it; the music or a clip couldn't be read; or the encoder failed.
 */
type FailedWhy = 'noEncoder' | 'stalled' | 'music' | 'clip' | 'encoder';

/** The host's error for a failed export. */
function exportError(why: FailedWhy, error: unknown): EditorError {
  const message = error instanceof Error ? error.message : String(error);
  const code: EditorErrorCode =
    why === 'noEncoder'
      ? 'E_NO_ENCODER'
      : why === 'stalled'
      ? 'E_STALLED'
      : why === 'music'
      ? 'E_ASSETS'
      : why === 'clip'
      ? 'E_URI_ACCESS'
      : errorCodeOf(error) === 'E_OOM'
      ? 'E_OOM'
      : 'E_RENDER';
  return new EditorError(code, `Export failed: ${message}`, { cause: error });
}

/** Without a host to take the video: a download (for trying the editor alone). */
function download(result: ExportResult): void {
  const url = URL.createObjectURL(result.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A file name without characters file systems refuse. */
const safeName = (name: string): string =>
  name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Stellar edit';

/**
 * Export: a dialog over the editor. Settings in one row, the sound, the
 * file name; Export encodes in this browser with progress, elapsed and
 * time left, then hands the video to the host (its onExport). Failures
 * say where the encoder stopped and offer Try 720p after a 1080p failure.
 */
export function ExportDialog({
  title,
  timeline,
  signals,
  height,
  fps,
  onClose,
  onDone,
}: {
  title: string;
  timeline: Timeline;
  signals: readonly ClipSignals[];
  height: ExportHeight;
  fps: number;
  onClose: () => void;
  /** The host has the video: the editor is done. */
  onDone: () => void;
}): ReactElement {
  const { resolveMediaFile, deliverExport, exportFileName, reportError } =
    useServices();
  const ids = useId();
  const [name, setName] = useState(exportFileName ?? title);
  const [state, setState] = useState<State>({ kind: 'settings' });
  const abort = useRef<AbortController | null>(null);
  // Now, for the clock under the progress (it moves even between frames).
  const [now, setNow] = useState(0);
  const lengthSec = editLengthSec(timeline.clips);
  const rate: 30 | 60 = fps >= 60 ? 60 : 30;
  const music = timeline.music.off ? null : getTrack(timeline.music.trackId);
  const tooLong = lengthSec > MAX_EXPORT_SEC;
  // Closing the tab mid-export loses the video: the browser asks first.
  useLeaveWarning(state.kind === 'saving' || state.kind === 'finishing');

  // The clock under the progress moves even between frames.
  useEffect(() => {
    if (state.kind !== 'saving') return;
    const timer = window.setInterval(() => setNow(clockNow()), 500);
    return () => window.clearInterval(timer);
  }, [state.kind]);
  useEffect(() => () => abort.current?.abort(), []);

  /** Hands the made video to the host; kept to try again if that fails. */
  const deliver = async (result: ExportResult): Promise<void> => {
    if (!deliverExport) {
      download(result);
      setState({
        kind: 'saved',
        name: result.fileName,
        bytes: result.blob.size,
      });
      return;
    }
    setState({ kind: 'finishing', result });
    try {
      await deliverExport(result);
      setState({
        kind: 'saved',
        name: result.fileName,
        bytes: result.blob.size,
      });
    } catch {
      setState({ kind: 'handoffFailed', result });
    }
  };

  const save = async (at: ExportHeight): Promise<void> => {
    const fileName = `${safeName(name)}.mp4`;
    const controller = new AbortController();
    abort.current = controller;
    const startedAt = clockNow();
    setState({ kind: 'saving', progress: 0, startedAt, editSec: 0 });
    let reached = 0;
    // Which file couldn't be read, if one couldn't: the music or a clip.
    let unread: 'music' | 'clip' | null = null;
    const resolveFile = (uri: string): Promise<MediaBlob> =>
      resolveMediaFile(uri).catch((error: unknown) => {
        unread ??= isBundled(uri) ? 'music' : 'clip';
        throw error;
      });
    try {
      // In memory: the host gets one Blob.
      const blob = await exportEdit(forNative(timeline, signals), {
        height: at,
        fps: rate,
        resolveFile,
        signal: controller.signal,
        onProgress: p => {
          reached = p.editSec;
          setState({ kind: 'saving', startedAt, ...p });
        },
      });
      if (!blob) throw new Error('No video was made.');
      const { width, height: h } = outputSize(timeline.aspect, at);
      abort.current = null;
      await deliver({
        blob,
        fileName,
        durationSec: lengthSec,
        width,
        height: h,
      });
    } catch (error) {
      if (errorCodeOf(error) === 'E_CANCELLED') {
        setState({ kind: 'settings' });
        return;
      }
      const code = errorCodeOf(error);
      const why: FailedWhy =
        code === 'E_UNSUPPORTED_CODEC'
          ? 'noEncoder'
          : code === 'E_TIMEOUT'
          ? 'stalled'
          : unread ?? 'encoder';
      const detail = error instanceof Error ? error.message : String(error);
      // For the host's developers: the real error, with its stack.
      console.error('[stellar-video-editor] Export failed:', error);
      reportError(exportError(why, error));
      setState({ kind: 'failed', at: reached, height: at, why, detail });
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
                  if (e.key === 'Enter' && !tooLong) void save(height);
                }}
              />
              <span className={styles.ext}>.mp4</span>
            </div>
            <p className={styles.note}>
              {tooLong ? t.tooLong(formatDuration(MAX_EXPORT_SEC)) : t.note}
            </p>
            <div className="dialog-actions">
              <Button onClick={close}>{t.cancel}</Button>
              <Button
                variant="primary"
                disabled={tooLong}
                onClick={() => void save(height)}
              >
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
              {state.why === 'noEncoder'
                ? t.noEncoder(state.detail)
                : state.why === 'stalled'
                ? t.stalledBody(formatDuration(state.at))
                : state.why === 'music'
                ? t.musicFailed
                : state.why === 'clip'
                ? t.clipFailed
                : t.failedBody(formatDuration(state.at))}
            </p>
            {state.why !== 'noEncoder' ? (
              <p className={styles.detail}>{t.detail(state.detail)}</p>
            ) : null}
            <div className="dialog-actions">
              {state.height > 720 &&
              (state.why === 'encoder' || state.why === 'stalled') ? (
                <Button onClick={() => void save(720)}>{t.try720}</Button>
              ) : null}
              <Button variant="primary" onClick={() => void save(state.height)}>
                {t.tryAgain}
              </Button>
            </div>
          </>
        );
      case 'finishing':
        return (
          <p className={styles.savingName} role="status">
            {t.finishing}
          </p>
        );
      case 'handoffFailed': {
        const { result } = state;
        return (
          <>
            <p className={styles.failTitle}>{t.handoffFailedTitle}</p>
            <p className={styles.note}>{t.handoffFailedBody}</p>
            <div className="dialog-actions">
              <Button onClick={close}>{t.cancel}</Button>
              <Button variant="primary" onClick={() => void deliver(result)}>
                {t.tryAgain}
              </Button>
            </div>
          </>
        );
      }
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
              <Button
                variant="primary"
                onClick={deliverExport ? onDone : onClose}
              >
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
      onClose={
        state.kind === 'saving' || state.kind === 'finishing'
          ? () => undefined
          : close
      }
    >
      {body()}
    </Dialog>
  );
}

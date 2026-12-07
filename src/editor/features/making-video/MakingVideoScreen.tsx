import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useNavigate } from '../../temporary/router';
import { makingProgress } from 'stellar-core/services/making';
import { etaSeconds, stepStates } from 'stellar-core/utils/analyzingProgress';
import { useStore } from 'zustand';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import { useLeaveWarning } from '../../platform/useLeaveWarning';
import { useWakeLock } from '../../platform/useWakeLock';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { etaText } from './eta';
import { clipTitle, makingRows, type MakingRow } from './makingRows';
import styles from './MakingVideoScreen.module.css';
import { ScoreBars } from './ScoreBars';
import { StepList } from './StepList';

const t = strings.making;
/** Ticks on the progress beat rail (every 4th is a downbeat). */
const RAIL_TICKS = 40;

/**
 * Making video (web design 03): honest progress while Stellar reads each
 * clip in a worker, the best parts boxed as they're found, then straight
 * to Edit video. Cancel goes back to Chosen clips with them as they were.
 * Keeps the screen awake and asks before the tab is closed.
 */
export function MakingVideoScreen(): ReactElement | null {
  const navigate = useNavigate();
  const { maker, edit, chosen, mediaLibrary } = useServices();
  const making = useStore(maker);
  const timeline = useStore(edit, s => s.timeline);
  const preset = useStore(edit, s => s.preset);
  const chosenClips = useStore(chosen, s => s.clips);
  const [now, setNow] = useState(Date.now);

  const running = making.status === 'reading' || making.status === 'finishing';
  useWakeLock(running);
  useLeaveWarning(running);

  // The time left moves once a second.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  // Where the run goes next: the edit, or back to the clips.
  useEffect(() => {
    if (making.status === 'made') {
      void navigate(`/edit/${making.projectId ?? 'unsaved'}`, {
        replace: true,
      });
    } else if (making.status === 'idle' || making.status === 'cancelled') {
      void navigate('/new', { replace: true });
    }
  }, [making.status, making.projectId, navigate]);

  // Leaving the page any way (back, a link) stops the run. React's dev
  // check mounts twice; a microtask lets the second mount keep it going.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) maker.getState().cancel();
      });
    };
  }, [maker]);

  const titleOf = (uri: string): string =>
    clipTitle(chosenClips.find(c => c.uri === uri)?.name ?? '');
  const thumbOf = (uri: string): string | null =>
    chosenClips.find(c => c.uri === uri)?.thumbnail ?? null;

  if (making.status === 'failed') {
    const tryAgain = (): void => {
      const { clipOrder, mode } = edit.getState();
      const uris = making.uris;
      // From the click: the browser may ask to read the files again.
      void mediaLibrary
        .requestAccess(uris)
        .catch(() => uris)
        .then(() => maker.getState().start(uris, { mode, order: clipOrder }));
    };
    return (
      <div className={styles.failedPage}>
        <section
          className={styles.failed}
          role="alert"
          aria-labelledby="making-failed"
        >
          <span className={styles.failedIcon}>
            <Icon name="alert" size={26} />
          </span>
          <h1 id="making-failed" className={styles.failedTitle}>
            {t.failedTitle}
          </h1>
          <p className={styles.failedText}>
            {making.failure === 'noMoments'
              ? t.noMoments
              : t.noneReadable(making.uris.length)}
          </p>
          <p className={styles.failedText}>{t.nothingChanged}</p>
          <div className={styles.failedActions}>
            {making.failure === 'noneReadable' ? (
              <>
                <Button variant="primary" onClick={tryAgain}>
                  {t.tryAgain}
                </Button>
                <Button onClick={() => void navigate('/new')}>
                  {t.backToClips}
                </Button>
              </>
            ) : (
              // Nothing worth keeping: the same clips would fail again.
              <Button variant="primary" onClick={() => void navigate('/new')}>
                {t.backToClips}
              </Button>
            )}
          </div>
          {making.lastErrorCode && making.failure === 'noneReadable' ? (
            <p className={styles.code}>{making.lastErrorCode}</p>
          ) : null}
        </section>
      </div>
    );
  }

  if (!running) return null; // on its way to the edit or the clips

  const progress = makingProgress(making);
  const percent = Math.round(progress * 100);
  const lit = Math.round(progress * RAIL_TICKS);
  const total = making.uris.length;
  const eta = etaText(
    making.startedAt === null
      ? null
      : etaSeconds(now - making.startedAt, progress),
  );
  const line =
    making.status === 'finishing'
      ? t.finishing
      : t.clipLine(Math.min(making.doneCount + 1, total), total, eta);
  const rows = makingRows(making, timeline, preset);
  const found = timeline?.clips.length ?? 0;

  return (
    <div className={styles.page}>
      <div className={styles.columns}>
        <section className={styles.progress} aria-labelledby="making-title">
          <p
            className={styles.percent}
            role="progressbar"
            aria-label={t.progressLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            {percent}
            <span className={styles.percentSign}>%</span>
          </p>
          <h1 id="making-title" className={styles.title}>
            {t.title}
          </h1>
          <p className={styles.line}>{line}</p>
          <div className={styles.rail} aria-hidden="true">
            {Array.from({ length: RAIL_TICKS }, (_, i) => (
              <span
                key={i}
                className={styles.tick}
                data-down={i % 4 === 0 || undefined}
                data-lit={i < lit || undefined}
              />
            ))}
          </div>

          <div className={styles.card}>
            <h2 className={styles.micro}>{t.stepsTitle}</h2>
            <StepList states={stepStates(progress)} />
          </div>

          <p className={styles.keepOpen}>
            <Icon name="clock" size={20} className={styles.clock} />
            {t.keepOpen}
          </p>
        </section>

        <section className={styles.found} aria-labelledby="found-title">
          <div className={styles.foundHead}>
            <h2 id="found-title" className={styles.micro}>
              {t.foundTitle}
            </h2>
            <p className={styles.soFar}>{t.soFar(found)}</p>
          </div>
          <ul className={styles.rows}>
            {rows.map(row => (
              <Row
                key={row.uri}
                row={row}
                title={titleOf(row.uri)}
                thumbnail={thumbOf(row.uri)}
                current={making.current}
              />
            ))}
          </ul>
          <p className={styles.legend} aria-hidden="true">
            <span className={styles.swatchPicked} />
            {t.picked}
            <span className={styles.swatchScore} />
            {t.perSecond}
          </p>
        </section>
      </div>

      <div className={styles.actions}>
        <Button
          className={styles.cancel}
          onClick={() => maker.getState().cancel()}
        >
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}

function Row({
  row,
  title,
  thumbnail,
  current,
}: {
  row: MakingRow;
  title: string;
  thumbnail: string | null;
  current: number;
}): ReactElement {
  const state =
    row.state === 'now'
      ? t.rowReading
      : row.state === 'skipped'
      ? t.rowSkipped
      : t.rowWaiting;
  return (
    <li
      className={styles.row}
      data-state={row.state}
      aria-label={t.rowLabel(title, row.picks, state)}
    >
      <span className={styles.thumb}>
        {thumbnail ? <img src={thumbnail} alt="" /> : null}
      </span>
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>
          {title}
          {row.state === 'skipped' ? (
            <span className={styles.rowNote}> · {t.rowSkipped}</span>
          ) : null}
        </span>
        {row.state === 'done' ? (
          <ScoreBars bars={row.bars} picked={row.picked} />
        ) : row.state === 'now' ? (
          <span className={styles.scan} aria-hidden="true">
            <span
              className={styles.scanLine}
              style={{ left: `${Math.round(current * 100)}%` }}
            />
          </span>
        ) : (
          <span className={styles.dashes} aria-hidden="true" />
        )}
      </span>
      <span className={styles.rowCount} aria-hidden="true">
        {row.state === 'done' ? row.picks : row.state === 'now' ? '…' : '–'}
      </span>
    </li>
  );
}

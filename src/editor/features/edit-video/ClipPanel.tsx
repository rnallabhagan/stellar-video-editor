import { useId, type ReactElement, type ReactNode } from 'react';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Icon, type IconName } from '../../ui/Icon';
import { PanelTabs } from '../../ui/PanelTabs';
import { Segmented } from '../../ui/Segmented';
import { Switch } from '../../ui/Switch';
import { tabId, tabPanelId } from '../../ui/panelTabIds';
import { shortcutOf } from './editorKeys';
import styles from './ClipPanel.module.css';

const t = strings.edit.clip;

export type ClipPanelInfo = {
  /** 1-based place in the edit. */
  number: number;
  name: string;
  /** "3.0 s · 6 beats · cut on the beat". */
  meta: string;
  /** "Ana’s cake · 0:04.0–0:07.0 of 0:21". */
  from: string;
  /** "1×", "2×" or "Ramp". */
  speed: string;
  /** The clip's own sound, 0–2 (0 = muted; the panel only mutes / unmutes). */
  volume: number;
  /** The edit plays its clips' sound (the Video lane's speaker). */
  soundOn: boolean;
  /** More than one clip (the edit keeps at least one). */
  canDelete: boolean;
  /** Fill the edit's frame (cropped) or fit inside it (bars). */
  fit: 'fit' | 'fill';
  /**
   * Zoom relative to Fill (1): below shows more of the picture, down to
   * the whole of it. Null when the source size is unknown.
   */
  zoom: { value: number; in: number | null; out: number | null } | null;
};

export type ClipTab = 'clip' | 'effects' | 'filters' | 'adjust' | 'transition';
const TABS: readonly { id: ClipTab; icon: IconName }[] = [
  { id: 'clip', icon: 'film' },
  { id: 'effects', icon: 'motion' },
  { id: 'filters', icon: 'filter' },
  { id: 'adjust', icon: 'sun' },
  { id: 'transition', icon: 'transition' },
];

/**
 * The selected clip (owner's tabbed panel, 2026-12-02): its name and
 * length, then four tabs. Clip: Trim (with Find best part inside), Speed, Split, Duplicate,
 * Delete and its sound. Effects, Filters and Adjust show their tool
 * ([children], a draft until Done). ← → move between tabs; Done or Esc
 * goes back to the video's settings.
 */
export function ClipPanel({
  info,
  tab,
  onTab,
  onDone,
  onSplit,
  onCut,
  onDuplicate,
  onTrim,
  onSpeed,
  onDelete,
  onVolume,
  hasCut,
  onFit,
  onZoom,
  children,
}: {
  info: ClipPanelInfo;
  tab: ClipTab;
  onTab: (tab: ClipTab) => void;
  onDone: () => void;
  onSplit: () => void;
  /** Long videos' quick cuts at the playhead; absent elsewhere. */
  onCut?: (side: 'start' | 'end') => void;
  onDuplicate: () => void;
  /** Trim (its screen also finds the best part); null until it can open. */
  onTrim: (() => void) | null;
  /** Opens Speed (design 06). */
  onSpeed: () => void;
  onDelete: () => void;
  onVolume: (volume: number) => void;
  /** The edit has a cut (two clips or more): the Transition tab shows. */
  hasCut: boolean;
  onFit: (fit: 'fit' | 'fill') => void;
  onZoom: (zoom: number) => void;
  /** The open tool for the Effects, Filters, Adjust and Transition tabs. */
  children?: ReactNode;
}): ReactElement {
  const ids = useId();
  const muted = info.volume === 0;

  const key = (action: 'trim' | 'split' | 'duplicate'): string =>
    shortcutLabel(shortcutOf(action));

  return (
    <section className={styles.panel} aria-labelledby={`${ids}-title`}>
      <header className={styles.head}>
        <div className={styles.headText}>
          <h2
            id={`${ids}-title`}
            className={styles.title}
            title={[info.name, info.from].filter(Boolean).join('\n')}
          >
            {t.title(info.number, info.name)}
          </h2>
          <p className={styles.meta}>{info.meta}</p>
        </div>
        <button
          type="button"
          className={styles.done}
          aria-label={t.doneLabel}
          title={t.doneLabel}
          aria-keyshortcuts="Escape"
          onClick={onDone}
        >
          <Icon name="down" size={20} />
        </button>
      </header>

      <PanelTabs<ClipTab>
        label={t.tabsLabel}
        idPrefix={ids}
        tabs={TABS.filter(tb => hasCut || tb.id !== 'transition').map(tb => ({
          ...tb,
          label: t.tabs[tb.id],
        }))}
        value={tab}
        onChange={onTab}
      />

      <div
        role="tabpanel"
        id={tabPanelId(ids)}
        aria-labelledby={tabId(ids, tab)}
        className={styles.body}
      >
        {tab !== 'clip' ? (
          children
        ) : (
          <div className={styles.scroll}>
            <button
              type="button"
              className={styles.row}
              aria-keyshortcuts={shortcutOf('trim')}
              disabled={!onTrim}
              title={onTrim ? undefined : strings.edit.toolLater}
              onClick={onTrim ?? undefined}
            >
              <Icon name="trim" size={20} className={styles.rowIcon} />
              <span className={styles.rowLabel}>{t.trim}</span>
              <kbd className={styles.kbd} aria-hidden="true">
                {key('trim')}
              </kbd>
            </button>
            <button
              type="button"
              className={styles.row}
              aria-label={t.speedLabel(info.speed)}
              onClick={onSpeed}
            >
              <Icon name="gauge" size={20} className={styles.rowIcon} />
              <span className={styles.rowLabel}>{t.speed}</span>
              <span className={styles.pill} aria-hidden="true">
                {info.speed}
                <Icon name="chevron" size={14} />
              </span>
            </button>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.action}
                aria-keyshortcuts={shortcutOf('split')}
                title={`${t.splitAtPlayhead} (${key('split')})`}
                onClick={onSplit}
              >
                <Icon name="split" size={18} />
                {t.split}
              </button>
              <button
                type="button"
                className={styles.action}
                aria-keyshortcuts={shortcutOf('duplicate')}
                title={`${t.duplicate} (${key('duplicate')})`}
                onClick={onDuplicate}
              >
                <Icon name="copy" size={18} />
                {t.duplicate}
              </button>
              <button
                type="button"
                className={`${styles.action} ${styles.danger}`}
                aria-keyshortcuts="Backspace"
                disabled={!info.canDelete}
                title={info.canDelete ? undefined : t.lastClip}
                onClick={onDelete}
              >
                <Icon name="trash" size={18} />
                {t.delete}
              </button>
            </div>
            {onCut ? (
              <div className={`${styles.actions} ${styles.cuts}`}>
                <button
                  type="button"
                  className={styles.action}
                  title={t.cutBeforeLabel}
                  onClick={() => onCut('start')}
                >
                  <Icon name="trim" size={18} />
                  {t.cutBefore}
                </button>
                <button
                  type="button"
                  className={styles.action}
                  title={t.cutAfterLabel}
                  onClick={() => onCut('end')}
                >
                  <Icon name="trim" size={18} />
                  {t.cutAfter}
                </button>
              </div>
            ) : null}

            <div className={styles.sound}>
              <Icon name="fullscreen" size={20} className={styles.rowIcon} />
              <span id={`${ids}-frame`} className={styles.rowLabel}>
                {t.frame}
              </span>
              <Segmented
                label={t.frame}
                options={[
                  { value: 'fill', label: t.fill },
                  { value: 'fit', label: t.fitWhole },
                ]}
                value={info.fit}
                onChange={onFit}
              />
            </div>
            {info.zoom ? <ZoomRow zoom={info.zoom} onZoom={onZoom} /> : null}
            {info.fit === 'fill' ? (
              <p className={styles.note}>{t.panHint}</p>
            ) : null}
            <div className={styles.sound}>
              <Icon
                name={muted ? 'mute' : 'volume'}
                size={20}
                className={styles.rowIcon}
              />
              <span id={`${ids}-mute`} className={styles.rowLabel}>
                {t.muteClip}
              </span>
              <Switch
                checked={muted}
                labelledBy={`${ids}-mute`}
                disabled={!info.soundOn}
                onChange={m => onVolume(m ? 0 : 1)}
              />
            </div>
            {info.soundOn ? null : <p className={styles.note}>{t.soundOff}</p>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Zoom − value + (the phone's Fit & zoom): steps from the whole picture past Fill. */
function ZoomRow({
  zoom,
  onZoom,
}: {
  zoom: NonNullable<ClipPanelInfo['zoom']>;
  onZoom: (zoom: number) => void;
}): ReactElement {
  const value =
    zoom.out === null && zoom.value < 1
      ? t.zoomWhole
      : t.zoomValue(Math.round(zoom.value * 100) / 100);
  const step = (to: number | null, label: string, icon: IconName) => (
    <button
      type="button"
      className={styles.zoomStep}
      aria-label={label}
      title={label}
      disabled={to === null}
      onClick={() => (to === null ? undefined : onZoom(to))}
    >
      <Icon name={icon} size={18} />
    </button>
  );
  return (
    <div className={styles.sound}>
      <Icon name="zoom" size={20} className={styles.rowIcon} />
      <span className={styles.rowLabel}>{t.zoom}</span>
      {step(zoom.out, t.zoomOut, 'minus')}
      <output className={styles.zoomValue} aria-live="polite">
        {value}
      </output>
      {step(zoom.in, t.zoomIn, 'plus')}
    </div>
  );
}

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { getTrack } from 'stellar-core/catalog/music/tracks';
import type { FpsChoice } from 'stellar-core/state/exportPrefsStore';
import type { EditingMode } from 'stellar-core/state/features';
import type { ExportHeight } from 'stellar-core/utils/exportSize';
import type {
  Aspect,
  EditMode,
  PresetId,
  TargetDurationSec,
} from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import { Icon, type IconName } from '../../ui/Icon';
import { PanelTabs } from '../../ui/PanelTabs';
import { tabId, tabPanelId } from '../../ui/panelTabIds';
import { Segmented } from '../../ui/Segmented';
import { Switch } from '../../ui/Switch';
import { AspectIcon } from './AspectIcon';
import styles from './ProjectPanel.module.css';
import { useTrackPreview } from './useTrackPreview';

const t = strings.edit.settings;
const heightLabel = (h: ExportHeight): string => (h === 2160 ? '4K' : `${h}p`);

/** Sizes offered (design 05); an edit in another shape still shows its own. */
const SIZES: readonly Aspect[] = ['9:16', '1:1', '16:9'];
const LENGTHS: readonly TargetDurationSec[] = [15, 30, 60];
const STYLES: readonly PresetId[] = ['action', 'people', 'scenic'];
const MODES: readonly EditingMode[] = ['standard', 'advanced'];

export type ProjectSettings = {
  aspect: Aspect;
  length: TargetDurationSec;
  snap: boolean;
  preset: PresetId;
  /** Long videos keep every clip whole: no length, style or beat. */
  long: boolean;
  /** Every clip's analysis is here (length and style re-make the edit). */
  canRemake: boolean;
  /** Saving: 720 / 1080 (4K where the encoder can), and the frame rate. */
  height: ExportHeight;
  heights: readonly ExportHeight[];
  fps: FpsChoice;
  /** What Same as clips comes to. */
  clipsFps: number;
  can60: boolean;
  trackId: string;
  /** The edit has music (not removed). */
  musicOn: boolean;
  /** Standard / Advanced (CLAUDE.md §1 "Feature modes"). */
  mode: EditingMode;
  musicMuted: boolean;
  /** The clips' own sound plays (the Video lane's speaker). */
  clipSound: boolean;
  /** Music ducks under speech. */
  duck: boolean;
  /** The Clips panel on the left shows. */
  binShown: boolean;
};

type SettingsTab = 'video' | 'sound' | 'smart' | 'timeline';
const TABS: readonly { id: SettingsTab; icon: IconName }[] = [
  { id: 'video', icon: 'film' },
  { id: 'sound', icon: 'music' },
  { id: 'smart', icon: 'pulse' },
  { id: 'timeline', icon: 'grip' },
];

/**
 * Video settings (design 05 `ProjectPanel`; owner, 2026-12-02: tabs like
 * the clip's): Video, Sound, Smart and Timeline, one line per setting with
 * its control on the right, so nothing moves on a click. Changes apply at
 * once, each one Undo step. [sizeAsk] changes when the top bar's chip was
 * clicked: the Video tab opens and Size takes focus.
 */
export function ProjectPanel({
  settings,
  sizeAsk,
  onAspect,
  onLength,
  onSnap,
  onStyle,
  onType,
  onHeight,
  onFps,
  onPickMusic,
  onMuteMusic,
  onRemoveMusic,
  onClipSound,
  onDuck,
  onMode,
  onFilters,
  onText,
  onZoomOut,
  onZoomIn,
  onFit,
  onClipsPanel,
  onClose,
}: {
  settings: ProjectSettings;
  sizeAsk: number;
  onAspect: (aspect: Aspect) => void;
  onLength: (sec: TargetDurationSec) => void;
  onSnap: (on: boolean) => void;
  onStyle: (preset: PresetId) => void;
  onType: (mode: EditMode) => void;
  onHeight: (height: ExportHeight) => void;
  onFps: (fps: FpsChoice) => void;
  /** The music picker (the same one as the Music lane). */
  onPickMusic: () => void;
  onMuteMusic: (muted: boolean) => void;
  onRemoveMusic: () => void;
  onClipSound: (on: boolean) => void;
  onDuck: (on: boolean) => void;
  onMode: (mode: EditingMode) => void;
  /** Whole edit tools (design 05): Filters for every clip, Text. */
  onFilters: () => void;
  onText: () => void;
  /** The timeline's zoom (as the View menu). */
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  onClipsPanel: () => void;
  /** Closes the panel where it covers the picture (narrow windows). */
  onClose?: () => void;
}): ReactElement {
  const ids = useId();
  const sizes = useRef<HTMLDivElement>(null);
  const preview = useTrackPreview();
  const track = getTrack(settings.trackId);
  const fpsValue: FpsChoice =
    settings.fps === 60 && !settings.can60 ? 30 : settings.fps;
  const [tab, setTab] = useState<SettingsTab>('video');

  // The chip was clicked: Video opens (now) and Size takes focus (drawn).
  const [seenAsk, setSeenAsk] = useState(sizeAsk);
  if (sizeAsk !== seenAsk) {
    setSeenAsk(sizeAsk);
    setTab('video');
  }
  useEffect(() => {
    if (sizeAsk === 0) return;
    const on = sizes.current?.querySelector<HTMLElement>(
      '[aria-checked="true"]',
    );
    on?.focus();
    on?.scrollIntoView({ block: 'nearest' });
  }, [sizeAsk]);

  const aspects = SIZES.includes(settings.aspect)
    ? SIZES
    : [...SIZES, settings.aspect];

  /**
   * One setting on one line: icon, name, its control on the right. Hints
   * are hover titles, so nothing below moves when a choice changes.
   */
  const setting = (
    icon: ReactNode,
    label: string,
    control: ReactNode,
    opts: { hint?: string; labelId?: string } = {},
  ): ReactElement => (
    <div className={styles.row} title={opts.hint}>
      <span className={styles.icon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.label} id={opts.labelId}>
        {label}
      </span>
      <div className={styles.control}>{control}</div>
    </div>
  );
  const icon = (name: IconName): ReactNode => <Icon name={name} size={18} />;
  const toggle = (
    id: string,
    name: IconName,
    label: string,
    checked: boolean,
    onChange: (on: boolean) => void,
    hint?: string,
    disabled = false,
  ): ReactElement =>
    setting(
      icon(name),
      label,
      <Switch
        checked={checked}
        onChange={onChange}
        labelledBy={`${ids}-${id}`}
        disabled={disabled}
      />,
      { hint, labelId: `${ids}-${id}` },
    );

  const sounding = preview.playing === settings.trackId;
  const styleHint = (p: PresetId): string =>
    p === 'people' && settings.mode === 'standard'
      ? t.peopleStandard
      : t.styleHints[p];

  const video = (
    <>
      {setting(
        icon('film'),
        t.typeShort,
        <Segmented<EditMode>
          label={t.type}
          className={styles.filled}
          value={settings.long ? 'long' : 'reel'}
          onChange={onType}
          disabled={!settings.canRemake}
          options={(['reel', 'long'] as const).map(m => ({
            value: m,
            label: t.types[m],
            title: t.typeHints[m],
          }))}
        />,
      )}
      {setting(
        icon('fullscreen'),
        t.size,
        <div ref={sizes} className={styles.fill}>
          <Segmented<Aspect>
            label={t.size}
            className={`${styles.filled} ${styles.stacked}`}
            value={settings.aspect}
            onChange={onAspect}
            options={aspects.map(a => ({
              value: a,
              label: a,
              ariaLabel: t.sizes[a],
              title: t.sizes[a],
              icon: <AspectIcon aspect={a} size={18} />,
            }))}
          />
        </div>,
      )}
      {settings.long
        ? null
        : setting(
            icon('clock'),
            t.length,
            <Segmented<string>
              label={t.length}
              className={styles.filled}
              value={String(settings.length)}
              onChange={v => onLength(Number(v) as TargetDurationSec)}
              disabled={!settings.canRemake}
              options={LENGTHS.map(sec => ({
                value: String(sec),
                label: t.lengthValue(sec),
              }))}
            />,
          )}
      {setting(
        icon('quality'),
        t.quality,
        <Segmented<string>
          label={t.resolution}
          className={styles.filled}
          value={String(settings.height)}
          onChange={v => onHeight(Number(v) as ExportHeight)}
          options={settings.heights.map(h => ({
            value: String(h),
            label: heightLabel(h),
          }))}
        />,
      )}
      {setting(
        icon('frames'),
        t.frameRate,
        <select
          className={styles.select}
          aria-label={t.frameRate}
          value={String(fpsValue)}
          onChange={e =>
            onFps(
              e.currentTarget.value === 'clips'
                ? 'clips'
                : (Number(e.currentTarget.value) as FpsChoice),
            )
          }
        >
          <option value="clips">{t.sameAsClips(settings.clipsFps)}</option>
          <option value="30">{t.fps(30)}</option>
          {settings.can60 ? <option value="60">{t.fps(60)}</option> : null}
        </select>,
      )}
      <div className={styles.tools}>
        <button type="button" className={styles.tool} onClick={onFilters}>
          <Icon name="filter" size={20} />
          <span className={styles.toolName}>{t.filtersAll}</span>
          <Icon name="chevron" size={16} />
        </button>
        <button type="button" className={styles.tool} onClick={onText}>
          <Icon name="text" size={20} />
          <span className={styles.toolName}>{t.text}</span>
          <Icon name="chevron" size={16} />
        </button>
      </div>
    </>
  );

  const sound = (
    <>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.play}
          aria-label={
            sounding
              ? strings.edit.musicPicker.stop(track.title)
              : strings.edit.musicPicker.play(track.title)
          }
          aria-pressed={sounding}
          disabled={!settings.musicOn}
          onClick={() => preview.toggle(settings.trackId)}
        >
          <Icon
            name={settings.musicOn ? (sounding ? 'pause' : 'play') : 'music'}
            size={16}
          />
        </button>
        <span
          className={styles.label}
          title={
            settings.musicOn
              ? t.trackMeta(
                  track.credit?.artist ?? '',
                  track.credit?.license ?? '',
                  Math.round(track.bpm),
                )
              : t.musicHint
          }
        >
          {settings.musicOn ? track.title : t.noMusic}
        </span>
        <button
          type="button"
          className={styles.change}
          aria-label={
            settings.musicOn ? t.changeMusic(track.title) : t.addMusic
          }
          aria-haspopup="dialog"
          onClick={onPickMusic}
        >
          {settings.musicOn ? t.change : t.add}
        </button>
      </div>
      {toggle(
        'mute',
        'mute',
        t.muteMusic,
        settings.musicOn && settings.musicMuted,
        onMuteMusic,
        undefined,
        !settings.musicOn,
      )}
      {setting(
        icon('trash'),
        t.removeMusic,
        <button
          type="button"
          className={styles.change}
          disabled={!settings.musicOn}
          onClick={onRemoveMusic}
        >
          {t.remove}
        </button>,
      )}
      {toggle(
        'clips',
        'volume',
        t.clipSound,
        settings.clipSound,
        onClipSound,
        t.clipSoundHint,
      )}
      {toggle(
        'duck',
        'wave',
        t.duck,
        settings.duck,
        onDuck,
        t.duckHint,
        !settings.musicOn,
      )}
    </>
  );

  const smart = (
    <>
      {setting(
        icon('gauge'),
        t.modeShort,
        <Segmented<EditingMode>
          label={t.mode}
          className={styles.filled}
          value={settings.mode}
          onChange={onMode}
          options={MODES.map(m => ({
            value: m,
            label: t.modes[m],
            title: t.modeHints[m],
          }))}
        />,
      )}
      {settings.long
        ? null
        : setting(
            icon('motion'),
            t.style,
            <Segmented<PresetId>
              label={t.style}
              className={styles.filled}
              value={settings.preset}
              onChange={onStyle}
              disabled={!settings.canRemake}
              options={STYLES.map(p => ({
                value: p,
                label: t.styleNames[p],
                title: styleHint(p),
              }))}
            />,
          )}
      {settings.long
        ? null
        : toggle('beat', 'magnet', t.beat, settings.snap, onSnap, t.beatHint)}
      <p className={styles.note}>
        {settings.canRemake ? t.modeNote : t.needsEveryClip}
      </p>
    </>
  );

  const timeline = (
    <>
      {setting(
        icon('swap'),
        t.zoom,
        <div className={styles.zoom}>
          <button
            type="button"
            className={styles.round}
            aria-label={strings.edit.timeline.zoomOut}
            onClick={onZoomOut}
          >
            <Icon name="minus" size={16} />
          </button>
          <button type="button" className={styles.change} onClick={onFit}>
            {strings.edit.timeline.fit}
          </button>
          <button
            type="button"
            className={styles.round}
            aria-label={strings.edit.timeline.zoomIn}
            onClick={onZoomIn}
          >
            <Icon name="plus" size={16} />
          </button>
        </div>,
      )}
      {toggle('bin', 'image', t.clipsPanel, settings.binShown, () =>
        onClipsPanel(),
      )}
    </>
  );

  return (
    <section className={styles.panel} aria-labelledby={`${ids}-title`}>
      <header className={styles.head}>
        <h2 id={`${ids}-title`} className={styles.title}>
          {t.title}
        </h2>
        {onClose ? (
          <button
            type="button"
            className={styles.close}
            aria-label={t.close}
            title={t.close}
            onClick={onClose}
          >
            <Icon name="close" size={20} />
          </button>
        ) : null}
      </header>
      <PanelTabs<SettingsTab>
        label={t.tabsLabel}
        idPrefix={ids}
        tabs={TABS.map(tb => ({ ...tb, label: t.tabs[tb.id] }))}
        value={tab}
        onChange={setTab}
      />
      <div
        role="tabpanel"
        id={tabPanelId(ids)}
        aria-labelledby={tabId(ids, tab)}
        className={styles.scroll}
      >
        {tab === 'video'
          ? video
          : tab === 'sound'
          ? sound
          : tab === 'smart'
          ? smart
          : timeline}
      </div>
    </section>
  );
}

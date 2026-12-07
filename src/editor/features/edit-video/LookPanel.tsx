import { useId, useState, type ReactElement } from 'react';
import { FILTER_CATEGORIES, FILTERS } from 'stellar-core/catalog/looks/filters';
import { ADJUSTMENTS, type lookOf } from 'stellar-core/engine/look';
import type { AdjustmentKey } from 'stellar-core/types/timeline';
import type { FilterCategory } from 'stellar-core/types/look';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Segmented } from '../../ui/Segmented';
import styles from './ToolPanel.module.css';

const t = strings.edit.look;

/**
 * Filters (web design 09, `FilterInspector`): None + the filters as
 * swatches of the clip's own frame, three to a row, by group; Strength;
 * Adjust's sliders; This clip / All clips. Everything is a draft the
 * viewer plays until Done (one Undo step); Cancel or Esc drops it.
 */
export function LookPanel({
  subtitle,
  bare = false,
  section,
  look,
  stills,
  allClips,
  clipCount,
  onFilter,
  onStrength,
  onAdjust,
  onAllClips,
  onReset,
  onCancel,
  onDone,
}: {
  subtitle: string;
  /** Inside the clip's tabs: no header of its own. */
  bare?: boolean;
  /** Only filters or only adjustments (the clip's Filters / Adjust tabs). */
  section?: 'filters' | 'adjust';
  look: ReturnType<typeof lookOf>;
  /** Swatch picture per filter id ('' = the clip as it is), while loading absent. */
  stills: Readonly<Record<string, string>>;
  allClips: boolean;
  clipCount: number;
  onFilter: (id: string) => void;
  onStrength: (value: number) => void;
  onAdjust: (key: AdjustmentKey, value: number) => void;
  onAllClips: (all: boolean) => void;
  onReset: () => void;
  onCancel: () => void;
  onDone: () => void;
}): ReactElement {
  const ids = useId();
  const [ownTab, setTab] = useState<'filters' | 'adjust'>('filters');
  const tab = section ?? ownTab;
  const [group, setGroup] = useState<FilterCategory | 'all'>('all');
  const shown = FILTERS.filter(
    f => group === 'all' || f.categories.includes(group),
  );

  const slider = (
    key: string,
    label: string,
    value: number,
    bipolar: boolean,
    onChange: (v: number) => void,
  ): ReactElement => {
    const pct = Math.round(value * 100);
    return (
      <div className={styles.slider} key={key}>
        <label htmlFor={`${ids}-${key}`}>{label}</label>
        <output htmlFor={`${ids}-${key}`} className={styles.value}>
          {bipolar && pct > 0 ? `+${pct}` : pct}
        </output>
        <input
          id={`${ids}-${key}`}
          type="range"
          min={bipolar ? -100 : 0}
          max={100}
          step={1}
          value={pct}
          aria-describedby={`${ids}-hint`}
          onChange={e => onChange(Number(e.currentTarget.value) / 100)}
          onDoubleClick={() => onChange(0)}
        />
      </div>
    );
  };

  return (
    <section
      className={styles.panel}
      aria-labelledby={bare ? undefined : `${ids}-title`}
    >
      {bare ? null : (
        <header className={styles.head}>
          <div className={styles.headText}>
            <h2 id={`${ids}-title`} className={styles.title}>
              {t.title}
            </h2>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
          <button
            type="button"
            className={styles.quiet}
            aria-label={t.resetLabel(allClips)}
            onClick={onReset}
          >
            {t.reset}
          </button>
        </header>
      )}
      <div className={styles.scroll}>
        <div className={styles.block} hidden={section !== undefined}>
          <Segmented
            label={t.tabs}
            className={styles.wide}
            options={[
              { value: 'filters', label: t.filters },
              { value: 'adjust', label: t.adjust },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === 'filters' ? (
          <div className={styles.block}>
            <div
              className={`${styles.chips} ${styles.chipRail}`}
              role="group"
              aria-label={t.categories}
            >
              {(['all', ...FILTER_CATEGORIES] as const).map(c => (
                <button
                  key={c}
                  type="button"
                  className={styles.chip}
                  aria-pressed={group === c}
                  onClick={() => setGroup(c)}
                >
                  {c === 'all' ? t.all : t.categoryNames[c] ?? c}
                </button>
              ))}
            </div>
            <div
              className={styles.swatches}
              role="radiogroup"
              aria-label={t.swatches}
            >
              {[{ id: '', name: t.none }, ...shown].map(f => (
                <button
                  key={f.id || 'none'}
                  type="button"
                  role="radio"
                  aria-checked={look.filterId === f.id}
                  aria-label={f.id ? undefined : t.noneLabel}
                  className={styles.swatch}
                  onClick={() => onFilter(f.id)}
                >
                  <span className={styles.swatchPicture}>
                    {stills[f.id] ? <img src={stills[f.id]} alt="" /> : null}
                    {look.filterId === f.id ? (
                      <span className={styles.swatchCheck} aria-hidden="true">
                        <Icon name="check" size={14} />
                      </span>
                    ) : null}
                  </span>
                  {f.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className={styles.block}>
            {ADJUSTMENTS.map(({ key, bipolar }) =>
              slider(
                key,
                t.adjustments[key] ?? key,
                look.adjust[key],
                bipolar,
                v => onAdjust(key, v),
              ),
            )}
          </div>
        )}
        <p id={`${ids}-hint`} hidden>
          {t.sliderHint}
        </p>

        <div className={styles.block}>
          <h3 className={styles.section}>{t.applyTo}</h3>
          <Segmented
            label={t.applyTo}
            className={styles.wide}
            options={[
              { value: 'clip', label: t.thisClip },
              { value: 'all', label: t.allClips(clipCount) },
            ]}
            value={allClips ? 'all' : 'clip'}
            onChange={v => onAllClips(v === 'all')}
          />
        </div>
      </div>
      {tab === 'filters' && look.filterId ? (
        // Strength stays in view under the swatches (it was below the fold).
        <div className={styles.strengthBar}>
          {slider(
            'strength',
            t.strength,
            look.filterIntensity,
            false,
            onStrength,
          )}
        </div>
      ) : null}
      <footer className={styles.foot}>
        {bare ? (
          <button
            type="button"
            className={`${styles.quiet} ${styles.footStart}`}
            aria-label={t.resetLabel(allClips)}
            onClick={onReset}
          >
            {t.reset}
          </button>
        ) : null}
        <Button onClick={onCancel} aria-keyshortcuts="Escape">
          {t.cancel}
        </Button>
        <Button variant="primary" onClick={onDone}>
          {t.done}
        </Button>
      </footer>
    </section>
  );
}

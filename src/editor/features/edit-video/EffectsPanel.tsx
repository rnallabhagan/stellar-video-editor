import { useId, type ReactElement } from 'react';
import { EFFECTS, FREEZE_BEATS } from 'stellar-core/engine/effects';
import type { ClipEffect, EffectType } from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import styles from './ToolPanel.module.css';

const t = strings.edit.effects;

/**
 * Effects (web design 10, `EffectsInspector`): six effects with what each
 * does. The round button adds one at the playhead's beat for one beat (or
 * takes it off); an added one opens its Strength (Freeze frame: Hold in
 * beats). A draft the viewer plays until Done (one Undo step).
 */
export function EffectsPanel({
  subtitle,
  bare = false,
  effects,
  freezeAllowed,
  onToggle,
  onStrength,
  onHold,
  clipCount,
  countOf,
  onApplyAll,
  onRemoveAll,
  onCancel,
  onDone,
}: {
  subtitle: string;
  /** Inside the clip's tabs: no header of its own. */
  bare?: boolean;
  effects: readonly ClipEffect[];
  /** Sped clips don't freeze (their footage isn't 1:1 with the edit). */
  freezeAllowed: boolean;
  onToggle: (type: EffectType) => void;
  onStrength: (type: EffectType, value: number) => void;
  onHold: (beats: number) => void;
  /** Clips in the edit, and how many have each effect. */
  clipCount: number;
  countOf: (type: EffectType) => number;
  /** This clip's effect on every clip / off every clip (in the draft). */
  onApplyAll: (type: EffectType) => void;
  onRemoveAll: (type: EffectType) => void;
  onCancel: () => void;
  onDone: () => void;
}): ReactElement {
  const ids = useId();
  const on = (type: EffectType): ClipEffect | undefined =>
    effects.find(e => e.type === type);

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
        </header>
      )}
      <div className={styles.scroll}>
        {EFFECTS.map(({ type }) => {
          const effect = on(type);
          const name = t.names[type] ?? type;
          const blocked = type === 'freeze' && !freezeAllowed;
          return (
            <div key={type} className={styles.row}>
              <div className={styles.rowText}>
                <p id={`${ids}-${type}`} className={styles.rowName}>
                  {name}
                </p>
                <p className={styles.rowHint}>{t.descriptions[type]}</p>
                {effect && type === 'freeze' ? (
                  <div className={`${styles.rowBody} ${styles.slider}`}>
                    <label htmlFor={`${ids}-${type}-v`}>{t.hold}</label>
                    <output className={styles.value}>
                      {t.holdValue(effect.beats)}
                    </output>
                    <input
                      id={`${ids}-${type}-v`}
                      type="range"
                      min={FREEZE_BEATS[0]}
                      max={FREEZE_BEATS[FREEZE_BEATS.length - 1]}
                      step={1}
                      value={effect.beats}
                      aria-valuetext={t.holdValue(effect.beats)}
                      onChange={e => onHold(Number(e.currentTarget.value))}
                    />
                  </div>
                ) : effect ? (
                  <div className={`${styles.rowBody} ${styles.slider}`}>
                    <label htmlFor={`${ids}-${type}-v`}>{t.strength}</label>
                    <output className={styles.value}>
                      {Math.round(effect.strength * 100)}
                    </output>
                    <input
                      id={`${ids}-${type}-v`}
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(effect.strength * 100)}
                      onChange={e =>
                        onStrength(type, Number(e.currentTarget.value) / 100)
                      }
                    />
                  </div>
                ) : null}
                {(() => {
                  const n = countOf(type);
                  const canAll = effect !== undefined && n < clipCount;
                  const canNone = n > (effect ? 1 : 0);
                  if (!canAll && !canNone) return null;
                  return (
                    <div className={styles.everyClip}>
                      <span className={styles.value}>
                        {t.onClips(n, clipCount)}
                      </span>
                      {canAll ? (
                        <button
                          type="button"
                          className={styles.quiet}
                          onClick={() => onApplyAll(type)}
                        >
                          {t.useOnAll}
                        </button>
                      ) : null}
                      {canNone ? (
                        <button
                          type="button"
                          className={styles.quiet}
                          onClick={() => onRemoveAll(type)}
                        >
                          {t.removeFromAll}
                        </button>
                      ) : null}
                    </div>
                  );
                })()}
              </div>
              <button
                type="button"
                className={styles.round}
                aria-pressed={effect !== undefined}
                aria-label={effect ? t.remove(name) : t.add(name)}
                title={effect ? t.remove(name) : t.add(name)}
                disabled={blocked}
                onClick={() => onToggle(type)}
              >
                <Icon name={effect ? 'check' : 'plus'} size={18} />
              </button>
            </div>
          );
        })}
      </div>
      <footer className={styles.foot}>
        <p className={styles.note}>
          {t.count(effects.length)}
          {effects.length > 0 ? ` · ${t.countHint}` : ''}
        </p>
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

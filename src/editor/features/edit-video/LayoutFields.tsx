import { useId, type ReactElement } from 'react';
import type { TextPatch } from 'stellar-core/engine/text';
import {
  circleOf,
  MAX_CIRCLE_RADIUS,
  MIN_CIRCLE_RADIUS,
  MIN_CIRCLE_SPAN,
  SPIRAL_DEFAULTS,
  SPIRAL_RADIUS,
  SPIRAL_TURNS,
  stackLinesOf,
  STEPS_DEFAULTS,
  STEPS_SHIFT,
  WAVE_AMPLITUDE,
  WAVE_DEFAULTS,
  WAVE_LENGTH,
} from 'stellar-core/engine/textLayout';
import type { TextOverlay } from 'stellar-core/types/timeline';
import { strings } from '../../i18n/en';
import { Segmented } from '../../ui/Segmented';
import { Switch } from '../../ui/Switch';
import styles from './ToolPanel.module.css';

const t = strings.edit.text;

type FieldsProps = {
  text: TextOverlay;
  onChange: (patch: TextPatch) => void;
};

/** A labelled slider with its value read out beside the label. */
function RangeField({
  label,
  shown,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  shown: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}): ReactElement {
  const id = useId();
  return (
    <div className={styles.fieldGroup}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label}
        <output className={styles.value} htmlFor={id}>
          {shown}
        </output>
      </label>
      <input
        id={id}
        className={styles.range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}

/** Which word is big: the longest (absent), none (−1) or one of the words. */
function BigWordField({
  text,
  value,
  onChange,
}: {
  text: TextOverlay;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}): ReactElement {
  const id = useId();
  const words = text.text.split(/\s+/).filter(Boolean);
  const chip = (v: number | undefined, label: string, key: string) => (
    <button
      key={key}
      type="button"
      className={styles.chip}
      aria-pressed={value === v}
      onClick={() => onChange(v)}
    >
      {label}
    </button>
  );
  return (
    <div className={styles.fieldGroup}>
      <h3 className={styles.fieldLabel} id={id}>
        {t.bigWord}
      </h3>
      <div className={styles.chips} role="group" aria-labelledby={id}>
        {chip(undefined, t.bigAuto, 'auto')}
        {chip(-1, t.bigNone, 'none')}
        {words.map((w, i) => chip(i, w, `w${i}`))}
      </div>
    </div>
  );
}

const pct = (v: number): string => `${Math.round(v * 100)} %`;
const em = (v: number): string => v.toFixed(1);

/**
 * Circle's settings: ring size, how much of it the words fill, top or
 * bottom, the arc line and the big word. Its centre is the text's place
 * (drag it on the picture).
 */
export function CircleFields({ text, onChange }: FieldsProps): ReactElement {
  const ids = useId();
  const c = circleOf(text);
  const set = (patch: NonNullable<TextOverlay['circle']>): void =>
    onChange({ circle: { ...text.circle, ...patch } });
  return (
    <>
      <RangeField
        label={t.ring}
        shown={pct(c.radius)}
        min={Math.round(MIN_CIRCLE_RADIUS * 100)}
        max={Math.round(MAX_CIRCLE_RADIUS * 100)}
        step={1}
        value={Math.round(c.radius * 100)}
        onChange={v => set({ radius: v / 100 })}
      />
      <RangeField
        label={t.arc}
        shown={c.span >= 360 ? t.fullRing : t.degrees(c.span)}
        min={MIN_CIRCLE_SPAN}
        max={360}
        step={10}
        value={c.span}
        onChange={span => set({ span })}
      />
      <div className={styles.fieldGroup}>
        <h3 className={styles.fieldLabel} id={`${ids}-along`}>
          {t.along}
        </h3>
        <Segmented<'top' | 'bottom'>
          label={t.along}
          className={styles.wide}
          options={(['top', 'bottom'] as const).map(v => ({
            value: v,
            label: t.alongs[v],
          }))}
          value={c.bottom ? 'bottom' : 'top'}
          onChange={v => set({ bottom: v === 'bottom' || undefined })}
        />
      </div>
      <div className={styles.fieldGroup}>
        <span
          className={`${styles.fieldLabel} ${styles.switchRow}`}
          id={`${ids}-line`}
        >
          {t.arcLine}
          <Switch
            checked={c.accent}
            labelledBy={`${ids}-line`}
            onChange={on => set({ accent: on ? undefined : false })}
          />
        </span>
      </div>
      <BigWordField
        text={text}
        value={text.circle?.bigWord}
        onChange={bigWord => set({ bigWord })}
      />
    </>
  );
}

/** Wave's settings: how high and how long the wave is. */
export function WaveFields({ text, onChange }: FieldsProps): ReactElement {
  const w = { ...WAVE_DEFAULTS, ...text.wave };
  const set = (patch: NonNullable<TextOverlay['wave']>): void =>
    onChange({ wave: { ...text.wave, ...patch } });
  return (
    <>
      <RangeField
        label={t.waveHeight}
        shown={em(w.amplitude)}
        min={WAVE_AMPLITUDE[0]}
        max={WAVE_AMPLITUDE[1]}
        step={0.1}
        value={w.amplitude}
        onChange={amplitude => set({ amplitude })}
      />
      <RangeField
        label={t.waveLength}
        shown={em(w.wavelength)}
        min={WAVE_LENGTH[0]}
        max={WAVE_LENGTH[1]}
        step={0.5}
        value={w.wavelength}
        onChange={wavelength => set({ wavelength })}
      />
    </>
  );
}

/** Spiral's settings: its size and how many turns. Its centre is the text's place. */
export function SpiralFields({ text, onChange }: FieldsProps): ReactElement {
  const sp = { ...SPIRAL_DEFAULTS, ...text.spiral };
  const set = (patch: NonNullable<TextOverlay['spiral']>): void =>
    onChange({ spiral: { ...text.spiral, ...patch } });
  return (
    <>
      <RangeField
        label={t.spiralSize}
        shown={pct(sp.radius)}
        min={Math.round(SPIRAL_RADIUS[0] * 100)}
        max={Math.round(SPIRAL_RADIUS[1] * 100)}
        step={1}
        value={Math.round(sp.radius * 100)}
        onChange={v => set({ radius: v / 100 })}
      />
      <RangeField
        label={t.turns}
        shown={sp.turns.toFixed(2).replace(/\.?0+$/, '')}
        min={SPIRAL_TURNS[0]}
        max={SPIRAL_TURNS[1]}
        step={0.25}
        value={sp.turns}
        onChange={turns => set({ turns })}
      />
    </>
  );
}

/** Steps' setting: how far each word steps right. */
export function StepsFields({ text, onChange }: FieldsProps): ReactElement {
  const shift = text.steps?.shift ?? STEPS_DEFAULTS.shift;
  return (
    <RangeField
      label={t.stepWidth}
      shown={em(shift)}
      min={STEPS_SHIFT[0]}
      max={STEPS_SHIFT[1]}
      step={0.1}
      value={shift}
      onChange={v => onChange({ steps: { shift: v } })}
    />
  );
}

/** Split's setting: the big word across the middle. */
export function SplitFields({ text, onChange }: FieldsProps): ReactElement {
  return (
    <BigWordField
      text={text}
      value={text.split?.bigWord}
      onChange={bigWord => onChange({ split: { bigWord } })}
    />
  );
}

const SIZES = { auto: 0, small: 0.8, medium: 1.3, large: 2 } as const;
type SizeName = keyof typeof SIZES;
const sizeName = (v: number | undefined): SizeName =>
  (Object.keys(SIZES) as SizeName[]).find(k => SIZES[k] === (v ?? 0)) ?? 'auto';

/** Stack's settings: a size for each line (Auto: short lines big). */
export function StackFields({ text, onChange }: FieldsProps): ReactElement {
  const ids = useId();
  const lines = stackLinesOf(text.text);
  const sizes = text.stack?.sizes ?? [];
  const setLine = (i: number, name: SizeName): void => {
    const next = lines.map((_, k) => (k === i ? SIZES[name] : sizes[k] ?? 0));
    onChange({
      stack: { sizes: next.some(v => v > 0) ? next : undefined },
    });
  };
  return (
    <div className={styles.fieldGroup}>
      <h3 className={styles.fieldLabel} id={`${ids}-sizes`}>
        {t.lineSizes}
      </h3>
      <div
        className={styles.lineSizes}
        aria-labelledby={`${ids}-sizes`}
        role="group"
      >
        {lines.map((line, i) => (
          <div key={i} className={styles.lineSize}>
            <span className={styles.lineText}>{line}</span>
            <Segmented<SizeName>
              label={t.lineSize(line)}
              options={(Object.keys(SIZES) as SizeName[]).map(k => ({
                value: k,
                label: t.sizes[k],
                ariaLabel: t.sizeNames[k],
                title: t.sizeNames[k],
              }))}
              value={sizeName(sizes[i])}
              onChange={name => setLine(i, name)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

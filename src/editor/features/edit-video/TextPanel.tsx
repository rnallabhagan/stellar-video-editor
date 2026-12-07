import {
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  getTextStyle,
  LAYOUT_TEXT_STYLES,
  TEXT_COLORS,
  TEXT_STYLES,
  type TextLayoutKind,
  type TextStyle,
} from 'stellar-core/catalog/text/styles';
import { editorFontFamilyOf } from 'stellar-media-web';
import {
  MAX_TEXT_CHARS,
  textAlignOf,
  textColorOf,
  textSizeOf,
  type TextPatch,
} from 'stellar-core/engine/text';
import type { TextAlign, TextOverlay } from 'stellar-core/types/timeline';
import { formatStamp } from 'stellar-core/utils/format';
import { strings } from '../../i18n/en';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Segmented } from '../../ui/Segmented';
import styles from './ToolPanel.module.css';
import {
  CircleFields,
  SpiralFields,
  SplitFields,
  StackFields,
  StepsFields,
  WaveFields,
} from './LayoutFields';
import { LayoutSample } from './LayoutSample';
import { MotionRow } from './MotionRow';

const t = strings.edit.text;
/** The layout styles first (owner), then the six block styles. */
const STYLES: readonly TextStyle[] = [...LAYOUT_TEXT_STYLES, ...TEXT_STYLES];
/** Each layout style's own settings. */
const LAYOUT_FIELDS: Record<
  TextLayoutKind,
  (props: {
    text: TextOverlay;
    onChange: (patch: TextPatch) => void;
  }) => ReactElement
> = {
  circle: CircleFields,
  stack: StackFields,
  wave: WaveFields,
  spiral: SpiralFields,
  steps: StepsFields,
  split: SplitFields,
};

/** A style tile's sample: "Aa" in its font, or a small Circle / Stack. */
function StyleSample({ style }: { style: TextStyle }): ReactElement {
  return style.layout ? (
    <LayoutSample styleId={style.id} className={styles.styleCanvas} />
  ) : (
    <span
      className={styles.styleSample}
      style={{ fontFamily: `"${editorFontFamilyOf(style)}"` }}
      aria-hidden="true"
    >
      {t.sample}
    </span>
  );
}

/**
 * Text (the Title tool; the phone's Text panel): add text in
 * one of the six styles at the playhead, then its words, style, colour,
 * size, alignment and when it shows. The viewer draws it live; Done keeps
 * every change as one Undo step, Cancel drops them.
 */
export function TextPanel({
  texts,
  selectedId,
  note,
  onAdd,
  onChange,
  onStartHere,
  onEndHere,
  onRemove,
  onNew,
  onCancel,
  onDone,
}: {
  texts: readonly TextOverlay[];
  selectedId: string | null;
  /** Why Add did nothing (full, too short), or null. */
  note: string | null;
  onAdd: (styleId: string) => void;
  onChange: (patch: TextPatch) => void;
  onStartHere: () => void;
  onEndHere: () => void;
  onRemove: () => void;
  /** Leave the selected text to add another (shows the Add styles). */
  onNew: () => void;
  onCancel: () => void;
  onDone: () => void;
}): ReactElement {
  const ids = useId();
  const text = texts.find(o => o.id === selectedId) ?? null;
  // A new (blank) text: its words field takes the focus, ready to type.
  const words = useRef<HTMLTextAreaElement>(null);
  const blankId = text && text.text === '' ? text.id : null;
  const layout = text ? getTextStyle(text.styleId).layout : undefined;
  const Fields = layout ? LAYOUT_FIELDS[layout] : null;
  useEffect(() => {
    if (blankId) words.current?.focus();
  }, [blankId]);

  const field = (
    id: string,
    label: ReactNode,
    control: ReactNode,
  ): ReactElement => (
    <div className={styles.fieldGroup}>
      <h3 className={styles.fieldLabel} id={`${ids}-${id}`}>
        {label}
      </h3>
      {control}
    </div>
  );

  const editor = text ? (
    <div className={styles.fields}>
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel} htmlFor={`${ids}-words`}>
          {t.inputLabel}
        </label>
        <textarea
          ref={words}
          id={`${ids}-words`}
          className={styles.words}
          rows={2}
          value={text.text}
          placeholder={t.placeholder}
          maxLength={MAX_TEXT_CHARS}
          onChange={e => onChange({ text: e.currentTarget.value })}
        />
      </div>
      {field(
        'motion',
        t.animation,
        <MotionRow
          labelledBy={`${ids}-motion`}
          styleId={text.styleId}
          value={text.animation}
          onChange={animation => onChange({ animation })}
        />,
      )}
      {Fields ? <Fields text={text} onChange={onChange} /> : null}
    </div>
  ) : null;

  return (
    <section className={styles.panel} aria-labelledby={`${ids}-title`}>
      <header className={styles.head}>
        <div className={styles.headText}>
          <h2 id={`${ids}-title`} className={styles.title}>
            {t.title}
          </h2>
          <p className={styles.subtitle}>{t.subtitle(texts.length)}</p>
        </div>
        {text ? (
          <>
            <button
              type="button"
              className={`${styles.quiet} ${styles.headAction}`}
              onClick={onNew}
            >
              <Icon name="plus" size={15} />
              {t.newText}
            </button>
            <button
              type="button"
              className={`${styles.quiet} ${styles.headAction}`}
              aria-label={t.removeLabel}
              title={t.removeLabel}
              onClick={onRemove}
            >
              <Icon name="trash" size={15} />
              {t.remove}
            </button>
          </>
        ) : null}
      </header>
      <div className={styles.scroll}>
        {editor}
        {text ? null : (
          <div className={styles.fields}>
            {field(
              'add',
              t.addTitle,
              <>
                <div className={styles.styles}>
                  {STYLES.map(style => (
                    <button
                      key={style.id}
                      type="button"
                      className={styles.styleTile}
                      aria-label={t.addLabel(
                        t.styles[style.id] ?? style.id,
                        t.styleHints[style.id] ?? '',
                      )}
                      onClick={() => onAdd(style.id)}
                    >
                      <StyleSample style={style} />
                      <span className={styles.styleName}>
                        {t.styles[style.id] ?? style.id}
                      </span>
                    </button>
                  ))}
                </div>
                <p className={styles.note} role="status">
                  {note ?? t.addHint}
                </p>
              </>,
            )}
          </div>
        )}

        {text ? (
          <div className={styles.fields}>
            {field(
              'style',
              t.style,
              <div
                className={styles.styles}
                role="radiogroup"
                aria-labelledby={`${ids}-style`}
              >
                {STYLES.map(style => (
                  <button
                    key={style.id}
                    type="button"
                    role="radio"
                    aria-checked={text.styleId === style.id}
                    className={styles.styleTile}
                    onClick={() => onChange({ styleId: style.id })}
                  >
                    <StyleSample style={style} />
                    <span className={styles.styleName}>
                      {t.styles[style.id] ?? style.id}
                    </span>
                  </button>
                ))}
              </div>,
            )}
            {field(
              'colour',
              t.colour,
              <div
                className={styles.swatchRow}
                role="radiogroup"
                aria-labelledby={`${ids}-colour`}
              >
                {TEXT_COLORS.map(hex => (
                  <button
                    key={hex}
                    type="button"
                    role="radio"
                    aria-checked={textColorOf(text).toUpperCase() === hex}
                    aria-label={t.colourLabel(hex)}
                    className={styles.colour}
                    style={{ background: hex }}
                    onClick={() => onChange({ color: hex })}
                  />
                ))}
              </div>,
            )}
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor={`${ids}-size`}>
                {t.size}
                <output className={styles.value} htmlFor={`${ids}-size`}>
                  {Math.round(textSizeOf(text) * 100)} %
                </output>
              </label>
              <input
                id={`${ids}-size`}
                className={styles.range}
                type="range"
                min={50}
                max={200}
                step={5}
                value={Math.round(textSizeOf(text) * 100)}
                onChange={e =>
                  onChange({ size: Number(e.currentTarget.value) / 100 })
                }
              />
            </div>
            {layout && layout !== 'stack'
              ? null
              : field(
                  'align',
                  t.align,
                  <Segmented<TextAlign>
                    label={t.align}
                    className={styles.wide}
                    options={(['left', 'center', 'right'] as const).map(a => ({
                      value: a,
                      label: '',
                      ariaLabel: t.aligns[a],
                      title: t.aligns[a],
                      icon: <AlignIcon align={a} />,
                    }))}
                    value={textAlignOf(text)}
                    onChange={align => onChange({ align })}
                  />,
                )}
            {field(
              'time',
              <>
                {t.time}
                <span className={styles.value}>
                  {t.timeRange(
                    formatStamp(text.startSec),
                    formatStamp(text.endSec),
                    (text.endSec - text.startSec).toFixed(1),
                  )}
                </span>
              </>,
              <div className={styles.buttons}>
                <button
                  type="button"
                  className={styles.quiet}
                  onClick={onStartHere}
                >
                  {t.startHere}
                </button>
                <button
                  type="button"
                  className={styles.quiet}
                  onClick={onEndHere}
                >
                  {t.endHere}
                </button>
              </div>,
            )}
          </div>
        ) : null}
      </div>
      <footer className={styles.foot}>
        <p />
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

/** Three lines set left, centred or right. */
function AlignIcon({ align }: { align: TextAlign }): ReactElement {
  const x = (w: number): number =>
    align === 'left' ? 3 : align === 'right' ? 17 - w : 10 - w / 2;
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      aria-hidden="true"
      className={styles.alignIcon}
    >
      {[14, 9, 12].map((w, i) => (
        <line key={i} x1={x(w)} x2={x(w) + w} y1={5 + i * 5} y2={5 + i * 5} />
      ))}
    </svg>
  );
}

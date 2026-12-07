import {
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import styles from './Segmented.module.css';

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  /** Drawn before the label (Size: the shape). */
  icon?: ReactNode;
  /** Read out instead of the label ("9:16 Tall" for "Tall"). */
  ariaLabel?: string;
  /** A hint on hover (what the choice does). */
  title?: string;
};

/**
 * A row of choices where one is on (a radio group): arrow keys move the
 * choice, as screen readers expect. `value` may be null when none applies
 * (e.g. the clips were put in an order of their own).
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
  disabled = false,
}: {
  label: string;
  options: readonly SegmentOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
  disabled?: boolean;
}): ReactElement {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = options.findIndex(o => o.value === value);
  const focusable = current < 0 ? 0 : current;

  const onKeyDown = (event: KeyboardEvent, index: number): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    refs.current[next]?.focus();
    onChange(options[next].value);
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={className ? `${styles.group} ${className}` : styles.group}
    >
      {options.map((option, i) => (
        <button
          key={option.value}
          ref={el => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={i === focusable ? 0 : -1}
          aria-label={option.ariaLabel}
          title={option.title}
          disabled={disabled}
          className={styles.option}
          onClick={() => onChange(option.value)}
          onKeyDown={event => onKeyDown(event, i)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}

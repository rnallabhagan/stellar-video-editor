import {
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Icon } from '../../ui/Icon';
import styles from './ChoiceList.module.css';

export type Choice<T extends string | number> = {
  value: T;
  label: string;
  /** A line under the label. */
  hint?: string;
  icon?: ReactNode;
};

/**
 * A vertical list where one choice is on, with a check (design 05 Size
 * list). A radio group: arrow keys move the choice, Tab leaves the list.
 */
export function ChoiceList<T extends string | number>({
  label,
  choices,
  value,
  onChange,
  disabled = false,
  id,
}: {
  label: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  id?: string;
}): ReactElement {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    choices.findIndex(c => c.value === value),
  );

  const onKeyDown = (event: KeyboardEvent, index: number): void => {
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
        ? -1
        : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + choices.length) % choices.length;
    refs.current[next]?.focus();
    onChange(choices[next].value);
  };

  return (
    <div role="radiogroup" aria-label={label} className={styles.list} id={id}>
      {choices.map((choice, i) => {
        const on = choice.value === value;
        return (
          <button
            key={String(choice.value)}
            ref={el => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === current ? 0 : -1}
            disabled={disabled}
            className={styles.choice}
            onClick={() => onChange(choice.value)}
            onKeyDown={e => onKeyDown(e, i)}
          >
            {choice.icon ? (
              <span className={styles.icon}>{choice.icon}</span>
            ) : null}
            <span className={styles.text}>
              <span className={styles.label}>{choice.label}</span>
              {choice.hint ? (
                <span className={styles.hint}>{choice.hint}</span>
              ) : null}
            </span>
            {on ? (
              <Icon name="check" size={18} className={styles.check} />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

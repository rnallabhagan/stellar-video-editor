import type { ReactElement } from 'react';
import type { StepState } from 'stellar-core/utils/analyzingProgress';
import { useStore } from 'zustand';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';
import { Icon } from '../../ui/Icon';
import styles from './MakingVideoScreen.module.css';

const t = strings.making;

/**
 * The five steps: done = garnet check, current = rose ring, waiting = grey
 * ring. Standard mode has no face step (CLAUDE.md §1 "Feature modes").
 */
export function StepList({
  states,
}: {
  states: readonly StepState[];
}): ReactElement {
  const mode = useStore(useServices().editingMode, s => s.mode);
  const steps = mode === 'advanced' ? t.steps : t.stepsStandard;
  return (
    <ol className={styles.steps}>
      {steps.map((label, i) => {
        const state = states[i] ?? 'pending';
        return (
          <li key={label} className={styles.step} data-state={state}>
            <span className={styles.stepMark} aria-hidden="true">
              {state === 'done' ? <Icon name="check" size={16} /> : null}
            </span>
            <span>
              {label}
              <span className="visually-hidden">
                {`, ${t.stepState[state]}`}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

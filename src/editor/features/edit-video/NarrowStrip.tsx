import type { ReactElement } from 'react';
import { strings } from '../../i18n/en';
import { Icon } from '../../ui/Icon';
import styles from './NarrowStrip.module.css';

/**
 * Below 720 px (design 05, narrow fallback): no timeline. The edit's clips
 * as a strip (click one to watch it), a plain note why, and Video
 * settings.
 */
export function NarrowStrip({
  stills,
  labels,
  onClip,
  settingsOpen,
  onSettings,
}: {
  stills: readonly (string | null | undefined)[];
  /** Read out for each clip ("Clip 3, Ana’s cake, 3.0 seconds"). */
  labels: readonly string[];
  onClip: (index: number) => void;
  settingsOpen: boolean;
  onSettings: () => void;
}): ReactElement {
  return (
    <div className={styles.narrow}>
      <ul className={styles.strip}>
        {stills.map((src, i) => (
          <li key={i}>
            <button
              type="button"
              aria-label={labels[i]}
              onClick={() => onClip(i)}
              style={src ? { backgroundImage: `url("${src}")` } : undefined}
            />
          </li>
        ))}
      </ul>
      <p className={styles.note}>
        <Icon name="fullscreen" size={16} />
        <span>{strings.edit.narrow}</span>
      </p>
      <button
        type="button"
        className={styles.settings}
        aria-expanded={settingsOpen}
        onClick={onSettings}
      >
        {strings.edit.settings.title}
      </button>
    </div>
  );
}

import type { ReactElement } from 'react';
import { strings } from '../../i18n/en';
import { shortcutLabel } from '../../platform/shortcuts';
import { Icon } from '../../ui/Icon';
import { shortcutOf } from './editorKeys';
import styles from './ClipBin.module.css';

const t = strings.edit.bin;
const a = strings.edit.adding;

/** What a bin row carries when dragged onto the timeline. */
export const BIN_DRAG_TYPE = 'application/x-stellar-video';

/** One picked video in the bin. */
export type BinSource = {
  uri: string;
  name: string;
  /** "0:12", or a dash when unknown. */
  lengthText: string;
  /** Parts of it the edit uses. */
  parts: number;
  /** Its still (undefined while decoding, null when it can't be read). */
  still: string | null | undefined;
  missing: boolean;
};

/**
 * Clips (248 wide): every video picked for this edit
 * with its length and how many parts the edit uses. + adds videos (⌘O);
 * drop videos on the card; drag a video onto the timeline to add a part.
 */
export function ClipBin({
  sources,
  onAdd,
}: {
  sources: readonly BinSource[];
  /** Add clips; left out when the host can't hand over more videos. */
  onAdd?: () => void;
}): ReactElement {
  return (
    <section className={styles.bin} aria-labelledby="bin-title">
      <header className={styles.head}>
        <h2 id="bin-title" className={styles.title}>
          {t.title}
        </h2>
        {onAdd ? (
          <button
            type="button"
            className={styles.add}
            aria-label={a.button}
            aria-keyshortcuts={shortcutOf('addClips')}
            title={`${a.button} (${shortcutLabel(shortcutOf('addClips'))})`}
            onClick={onAdd}
          >
            <Icon name="plus" />
          </button>
        ) : null}
      </header>
      <ul className={styles.list}>
        {sources.map(source => (
          <li
            key={source.uri}
            className={styles.row}
            draggable={!source.missing}
            title={a.dragHint(source.name)}
            onDragStart={e => {
              e.dataTransfer.setData(BIN_DRAG_TYPE, source.uri);
              e.dataTransfer.effectAllowed = 'copy';
            }}
          >
            <span className={styles.thumb}>
              {source.still ? <img src={source.still} alt="" /> : null}
            </span>
            <span className={styles.text}>
              <span className={styles.name}>{source.name}</span>
              <span className={styles.meta}>
                {source.missing
                  ? t.missing
                  : t.meta(source.lengthText, source.parts)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

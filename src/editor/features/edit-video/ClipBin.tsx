import { useState, type DragEvent, type ReactElement } from 'react';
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
 * Clips (design 05 `ClipBin`, 248 wide): every video picked for this edit
 * with its length and how many parts the edit uses. + adds videos (⌘O);
 * drop videos on the card; drag a video onto the timeline to add a part.
 */
export function ClipBin({
  sources,
  onAdd,
  onDropFiles,
}: {
  sources: readonly BinSource[];
  onAdd: () => void;
  onDropFiles: (data: DataTransfer) => void;
}): ReactElement {
  const [over, setOver] = useState(false);
  const hasFiles = (e: DragEvent): boolean =>
    Array.from(e.dataTransfer.types).includes('Files');
  return (
    <section className={styles.bin} aria-labelledby="bin-title">
      <header className={styles.head}>
        <h2 id="bin-title" className={styles.title}>
          {t.title}
        </h2>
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
      <div
        className={styles.drop}
        data-over={over ? 'true' : undefined}
        onDragOver={e => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          onDropFiles(e.dataTransfer);
        }}
      >
        <p className={styles.dropTitle}>{a.dropTitle}</p>
        <p>{a.dropBody}</p>
      </div>
    </section>
  );
}

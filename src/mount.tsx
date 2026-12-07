import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { EditorRoot } from './editor/app/EditorRoot';
import { createServices } from './editor/app/services';
import { loadEditorFonts } from './editor/host/fonts';
import './editor/styles/base.css';
import './editor/styles/tokens.css';
import { EditorError } from './errors';
import type { VideoInput } from './types';

/** Why the editor closed. */
export type CloseReason = 'user';

export interface StellarEditorOptions {
  /** The videos to edit, 1–20. Read once, when the editor mounts. */
  files: readonly VideoInput[];
  /** Where the host serves the editor's assets (fonts, music). Default `/stellar/`. */
  assetsUrl?: string;
  /** The user left the editor. The host unmounts it (`destroy()`). */
  onClose?: (event: { reason: CloseReason }) => void;
}

export interface StellarEditor {
  /** Unmounts the editor and forgets the videos. Safe to call twice. */
  destroy(): void;
}

const MAX_FILES = 20;

/** The Blob and display name behind one input; remote inputs come later. */
function toPicked(
  input: VideoInput,
  index: number,
): { file: Blob; name?: string } {
  if (input instanceof Blob) return { file: input };
  if (input.type === 'file') return { file: input.file, name: input.name };
  throw new EditorError(
    'E_INVALID_INPUT',
    `Video ${index + 1}: '${
      input.type
    }' inputs aren't supported yet; pass a File or Blob.`,
    { inputId: input.id },
  );
}

/**
 * Mounts the editor into [element] and starts making a video from
 * `files`. Throws an EditorError for wrong input before anything mounts.
 */
export function createStellarEditor(
  element: HTMLElement,
  options: StellarEditorOptions,
): StellarEditor {
  const { files } = options;
  if (files.length === 0) {
    throw new EditorError('E_NO_FILES', 'Pass at least one video.');
  }
  if (files.length > MAX_FILES) {
    throw new EditorError(
      'E_TOO_MANY_FILES',
      `Pass at most ${MAX_FILES} videos.`,
    );
  }
  const picked = files.map(toPicked);

  const assetsUrl = options.assetsUrl ?? '/stellar/';
  const services = createServices({ assetsUrl });
  const removeFonts = loadEditorFonts(assetsUrl);
  const root = createRoot(element);
  let destroyed = false;

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    services.maker.getState().cancel();
    root.unmount();
    services.mediaLibrary.clear();
    removeFonts();
  };

  void Promise.all(
    picked.map(async (p, i) => ({
      uri: await services.mediaLibrary.add(p),
      name: p.name ?? (p.file instanceof File ? p.file.name : `Video ${i + 1}`),
    })),
  ).then(videos => {
    if (destroyed) return;
    services.chosen.getState().add(videos);
    // Sets status 'reading' at once, so the Making screen doesn't leave.
    void services.maker.getState().start(
      videos.map(v => v.uri),
      { order: 'given' },
    );
    root.render(
      <StrictMode>
        <EditorRoot
          services={services}
          onLeave={() => options.onClose?.({ reason: 'user' })}
        />
      </StrictMode>,
    );
  });

  return { destroy };
}

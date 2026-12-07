import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type ReactElement,
  type Ref,
} from 'react';
// The editor itself: in the published package, `./index.js` (built
// separately, with its own React), so this wrapper adds only a few lines.
import { createStellarEditor, isEditorError } from 'stellar-video-editor-entry';
import type { EditorError } from './errors';
import type {
  StellarEditor as EditorHandle,
  StellarEditorOptions,
} from './mount';
import type { EditorConfig, VideoInput } from './types';

export interface StellarEditorProps {
  /** The videos to edit, 1–20. Read once on mount: remount (a new `key`) for another edit. */
  files: readonly VideoInput[];
  /** Read once on mount. */
  config?: EditorConfig;
  onExport?: StellarEditorOptions['onExport'];
  onClose?: StellarEditorOptions['onClose'];
  onError?: StellarEditorOptions['onError'];
  onRequestFiles?: StellarEditorOptions['onRequestFiles'];
  onRequestMusic?: StellarEditorOptions['onRequestMusic'];
  className?: string;
  style?: CSSProperties;
}

/** What a ref to `<StellarEditor>` can do. */
export interface StellarEditorRef {
  /** Opens Export, as if the user pressed it. */
  export(): void;
  /** Asks to close (the user may be asked to discard the edit). Resolves true if it closes. */
  requestClose(): Promise<boolean>;
}

function StellarEditorInner(
  props: StellarEditorProps,
  ref: Ref<StellarEditorRef>,
): ReactElement {
  const element = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle | null>(null);
  // The latest callbacks, so the host may pass new functions each render.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  // Files and config are read once, when the editor mounts.
  const initial = useRef(props);

  useImperativeHandle(
    ref,
    () => ({
      export: () => editor.current?.export(),
      requestClose: () =>
        editor.current?.requestClose() ?? Promise.resolve(true),
    }),
    [],
  );

  useEffect(() => {
    const host = element.current;
    if (!host) return;
    const { files, config } = initial.current;
    try {
      editor.current = createStellarEditor(host, {
        files,
        config,
        onExport: result => latest.current.onExport?.(result),
        onClose: event => latest.current.onClose?.(event),
        onError: error => latest.current.onError?.(error),
        onRequestFiles: initial.current.onRequestFiles
          ? request =>
              latest.current.onRequestFiles?.(request) ?? Promise.resolve([])
          : undefined,
        onRequestMusic: initial.current.onRequestMusic
          ? request =>
              latest.current.onRequestMusic?.(request) ?? Promise.resolve([])
          : undefined,
      });
    } catch (error) {
      // Wrong input or an unsupported browser: nothing mounted.
      if (isEditorError(error)) {
        const failure: EditorError = error;
        latest.current.onError?.(failure);
        latest.current.onClose?.({ reason: 'failed', error: failure });
      } else {
        throw error;
      }
    }
    return () => {
      editor.current?.destroy();
      editor.current = null;
    };
  }, []);

  return (
    <div
      ref={element}
      className={props.className}
      style={{ width: '100%', height: '100%', ...props.style }}
    />
  );
}

/**
 * The editor as a React component, for React 17 and later. It runs on its
 * own React inside a shadow root; this component only mounts and unmounts
 * it. Mount it while the editor is open (it frees decoders on unmount).
 */
export const StellarEditor = forwardRef(StellarEditorInner);

// A few lines, no state: bundled here too.
export { isEditorSupported } from './support';
export type {
  CloseReason,
  EditorConfig,
  EditorErrorCode,
  ExportResult,
  FileInput,
  InputLimits,
  LoaderInput,
  UrlInput,
  VideoInput,
} from './types';

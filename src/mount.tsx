import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { EditorRoot } from './editor/app/EditorRoot';
import {
  createServices,
  type PickedVideo,
  type Services,
} from './editor/app/services';
import {
  createViewStore,
  requestClose,
  type CloseEvent,
} from './editor/app/view';
import { loadEditorFonts } from './editor/host/fonts';
import { runHostPick } from './editor/host/hostPick';
import {
  readInput,
  resolveLimits,
  songFieldsOf,
  validateInputs,
  type HostInput,
} from './editor/host/inputs';
import type { Track } from 'stellar-core/types/music';
import './editor/styles/base.css';
import './editor/styles/tokens.css';
import { EditorError, isEditorError } from './errors';
import { isEditorSupported } from './support';
import type {
  AudioInput,
  CloseReason,
  EditorConfig,
  ExportResult,
  MediaRequest,
  VideoInput,
} from './types';

export interface StellarEditorOptions {
  /** The videos to edit, 1–20. Read once, when the editor mounts. */
  files: readonly VideoInput[];
  config?: EditorConfig;
  /**
   * The finished video. The editor waits for the promise ("Finishing…");
   * if it rejects, the user can try handing it over again.
   */
  onExport?: (result: ExportResult) => void | Promise<void>;
  /** The editor is done; the host unmounts it (`destroy()`). */
  onClose?: (event: { reason: CloseReason; error?: EditorError }) => void;
  /** A problem the editor carried on after (one video couldn't be read…). */
  onError?: (error: EditorError) => void;
  /**
   * Add clips: your picker, shown above the editor, picks more videos.
   * Resolve with an empty array if the user cancelled. Without it, Add
   * clips isn't shown.
   */
  onRequestFiles?: (request: MediaRequest) => Promise<readonly VideoInput[]>;
  /**
   * Music → From your library: your picker, shown above the editor, picks
   * one song (`maxCount` is 1). Resolve with an empty array if the user
   * cancelled. Without it, the button isn't shown.
   */
  onRequestMusic?: (request: MediaRequest) => Promise<readonly AudioInput[]>;
}

/** The most songs `config.music` may offer from the start. */
export const MAX_CONFIG_SONGS = 10;

export interface StellarEditor {
  /** Opens Export, as if the user pressed it (once the edit is made). */
  export(): void;
  /**
   * Asks to close, as the user's Close does: with an edit on screen the
   * user is asked to discard it. Resolves true if the editor closes.
   */
  requestClose(): Promise<boolean>;
  /** Unmounts the editor, stops its work and forgets the videos. Safe to call twice. */
  destroy(): void;
}

/**
 * Filled in at build time with every style the editor uses, so it can put
 * them in its own shadow root. Empty when running from source (tests).
 */
const EDITOR_CSS = '/*__STELLAR_EDITOR_CSS__*/';

/** The editor's styles, inside its shadow root only. */
function addStyles(shadow: ShadowRoot): void {
  if (!EDITOR_CSS || EDITOR_CSS.startsWith('/*__')) return;
  if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet === 'function') {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(EDITOR_CSS);
      shadow.adoptedStyleSheets = [sheet];
      return;
    } catch {
      // Older engines: a <style> element below.
    }
  }
  const style = document.createElement('style');
  style.textContent = EDITOR_CSS;
  shadow.append(style);
}

const EXPORT_HEIGHT = { '720p': 720, '1080p': 1080 } as const;

/** The host's config applied to a new edit, once making starts. */
function applyConfig(services: Services, config: EditorConfig): void {
  const edit = services.edit.getState();
  if (config.style) edit.setPreset(config.style);
  if (config.lengthSec) edit.setTarget(config.lengthSec);
  const prefs = services.exportPrefs.getState();
  if (config.quality) prefs.setHeight(EXPORT_HEIGHT[config.quality]);
  if (config.frameRate) {
    prefs.setFps(config.frameRate === 'auto' ? 'clips' : config.frameRate);
  }
  const aspect = config.aspect;
  if (aspect && aspect !== 'auto') {
    // The shape follows the clips while they're read; the host's wins once made.
    const stop = services.maker.subscribe(state => {
      if (state.status === 'made') {
        stop();
        services.edit.getState().setAspect(aspect);
      } else if (state.status === 'failed' || state.status === 'cancelled') {
        stop();
      }
    });
  }
}

/** A signal that aborts when either one does. */
function eitherAborts(a: AbortSignal, b: AbortSignal): AbortSignal {
  const both = new AbortController();
  const stop = (): void => both.abort();
  if (a.aborted || b.aborted) stop();
  a.addEventListener('abort', stop, { once: true });
  b.addEventListener('abort', stop, { once: true });
  return both.signal;
}

/** A stable id for a video the host gave none: the same file next time finds its cached analysis. */
function fingerprint(input: HostInput & { kind: 'blob' }): string {
  const modified =
    input.file instanceof File ? input.file.lastModified : 'blob';
  return `${input.name}|${input.file.size}|${modified}`;
}

function hasHostId(input: VideoInput): boolean {
  return !(input instanceof Blob) && typeof input.id === 'string';
}

/**
 * Mounts the editor into `element` and starts making a video from
 * `files`. The editor lives in its own shadow root: the host page's styles
 * don't reach it, and its styles don't reach the page. Throws an
 * EditorError before anything mounts when the browser can't run it or the
 * input is wrong.
 */
export function createStellarEditor(
  element: HTMLElement,
  options: StellarEditorOptions,
): StellarEditor {
  if (!isEditorSupported()) {
    throw new EditorError(
      'E_UNSUPPORTED_BROWSER',
      'This browser can’t run the editor (it needs WebCodecs).',
    );
  }
  const config = options.config ?? {};
  const limits = resolveLimits(config.limits);
  const inputs = validateInputs(options.files, limits);
  const songLimits = {
    maxFiles: MAX_CONFIG_SONGS,
    maxFileSizeBytes: limits.maxAudioSizeBytes,
  };
  const startSongs = config.music ?? [];
  const songInputs =
    startSongs.length > 0
      ? validateInputs(startSongs, songLimits, undefined, 'Song')
      : [];
  songInputs.forEach((input, i) =>
    songFieldsOf(startSongs[i], input.index, input.id),
  );
  const stableIds = inputs.map((input, i) =>
    hasHostId(options.files[i]) || input.kind !== 'blob'
      ? input.id
      : fingerprint(input),
  );

  const aborter = new AbortController();
  let destroyed = false;
  let closed = false;
  const report = (error: unknown): void => {
    if (destroyed) return;
    options.onError?.(
      isEditorError(error)
        ? error
        : new EditorError('E_DECODE', 'Something went wrong.', {
            cause: error,
          }),
    );
  };
  const onClose = (event: CloseEvent): void => {
    if (destroyed || closed) return;
    closed = true;
    options.onClose?.(event);
  };

  /** Leaves out a video longer than the host's limit. A video that can't be probed is let through: making the edit reports it. */
  const checkLength = async (uri: string, input: HostInput): Promise<void> => {
    let durationSec: number;
    try {
      ({ durationSec } = await services.media.probe(uri));
    } catch {
      return;
    }
    if (durationSec <= limits.maxDurationSec) return;
    services.mediaLibrary.remove(uri);
    throw new EditorError(
      'E_FILE_TOO_LARGE',
      `Video ${input.index + 1}: it is longer than the limit of ${
        limits.maxDurationSec
      } seconds.`,
      { inputId: input.id },
    );
  };

  /** The host's own id of each video it gave one, by uri (for `selectedIds`). */
  const hostIds = new Map<string, string>();
  const hostIdsOf = (uris: readonly string[]): string[] =>
    uris.flatMap(uri => {
      const id = hostIds.get(uri);
      return id === undefined ? [] : [id];
    });

  /** Reads inputs into the media library; failures go to onError, one each. */
  /**
   * Reads one song and adds it to "Your music": a song already there
   * (same id) isn't read again. Throws EditorError.
   */
  const addSong = async (
    raw: unknown,
    input: HostInput,
    hooks: { signal?: AbortSignal; onProgress?: (fraction: number) => void },
  ): Promise<Track> => {
    const known = services.hostMusic.store
      .getState()
      .tracks.find(
        t => input.hostId !== undefined && t.inputId === input.hostId,
      );
    if (known) return known;
    const fields = songFieldsOf(raw, input.index, input.id);
    const signal = hooks.signal
      ? eitherAborts(aborter.signal, hooks.signal)
      : aborter.signal;
    const read = await readInput(input, {
      signal,
      maxFileSizeBytes: limits.maxAudioSizeBytes,
      noun: 'Song',
    });
    return services.hostMusic.add(
      {
        file: read.file,
        ...(input.hostId === undefined ? {} : { id: input.hostId }),
        title: fields.title ?? read.name,
        ...(fields.artist === undefined ? {} : { artist: fields.artist }),
        ...(fields.hints === undefined ? {} : { hints: fields.hints }),
      },
      { signal, onProgress: hooks.onProgress },
    );
  };

  /** Reports a song's failure, except a cancel (the user chose it). */
  const reportSong = (error: unknown): null => {
    if (!(isEditorError(error) && error.code === 'E_CANCELLED')) report(error);
    return null;
  };

  const services = createServices({
    songLimits: {
      maxAudioDurationSec: limits.maxAudioDurationSec,
      maxAudioSizeBytes: limits.maxAudioSizeBytes,
    },
    requestMusic: options.onRequestMusic
      ? async hooks => {
          const onRequestMusic = options.onRequestMusic;
          if (!onRequestMusic) return null;
          const selectedIds = services.hostMusic.store
            .getState()
            .tracks.flatMap(t => (t.inputId === undefined ? [] : [t.inputId]));
          const picked =
            (await runHostPick(
              services.hostPick,
              'audio',
              aborter.signal,
              signal =>
                onRequestMusic({
                  kind: 'audio',
                  maxCount: 1,
                  selectedIds,
                  signal,
                }),
            ).catch((error: unknown) => {
              report(
                new EditorError('E_URI_ACCESS', 'Your picker failed.', {
                  cause: error,
                }),
              );
              return null;
            })) ?? [];
          if (picked.length === 0 || destroyed) return null;
          let batch: HostInput[];
          try {
            batch = validateInputs(
              picked,
              { ...songLimits, maxFiles: 1 },
              undefined,
              'Song',
            );
          } catch (error) {
            return reportSong(error);
          }
          return addSong(picked[0], batch[0], hooks).catch(reportSong);
        }
      : undefined,
    assetsUrl: config.assetsUrl,
    mode: config.editingMode,
    exportFileName: config.fileName,
    reportError: report,
    deliverExport: options.onExport
      ? async result => {
          await options.onExport?.(result);
        }
      : null,
    requestVideos: options.onRequestFiles
      ? async () => {
          const onRequestFiles = options.onRequestFiles;
          if (!onRequestFiles) return [];
          const inEdit = services.chosen.getState().clips;
          const maxCount = limits.maxFiles - inEdit.length;
          if (maxCount <= 0) {
            report(
              new EditorError(
                'E_TOO_MANY_FILES',
                `The edit already has ${limits.maxFiles} videos, the limit.`,
              ),
            );
            return [];
          }
          const more =
            (await runHostPick(
              services.hostPick,
              'video',
              aborter.signal,
              signal =>
                onRequestFiles({
                  kind: 'video',
                  maxCount,
                  selectedIds: hostIdsOf(inEdit.map(c => c.uri)),
                  signal,
                }),
            ).catch((error: unknown) => {
              report(
                new EditorError('E_URI_ACCESS', 'Your picker failed.', {
                  cause: error,
                }),
              );
              return null;
            })) ?? [];
          if (more.length === 0 || destroyed) return [];
          let batch: HostInput[];
          try {
            batch = validateInputs(more, { ...limits, maxFiles: maxCount });
          } catch (error) {
            report(error);
            return [];
          }
          const ids = batch.map((input, i) =>
            hasHostId(more[i]) || input.kind !== 'blob'
              ? input.id
              : fingerprint(input),
          );
          // Each one is downloaded when the editor asks (its tile shows at
          // once, "45% Loading"), and again on Retry.
          return batch.map(
            (input, i): PickedVideo => ({
              name: input.name,
              thumbnail: input.thumbnailUrl ?? null,
              read: async onProgress => {
                try {
                  const read = await readInput(input, {
                    signal: aborter.signal,
                    maxFileSizeBytes: limits.maxFileSizeBytes,
                    onProgress,
                    stream: true,
                  });
                  const uri = await services.mediaLibrary.add({
                    file: read.file,
                    name: read.name,
                    id: ids[i],
                  });
                  const complete = whenDownloaded(uri, read.complete);
                  complete.catch((error: unknown) => {
                    if (!quiet(error)) report(error);
                  });
                  await checkLength(uri, input);
                  if (input.hostId) hostIds.set(uri, input.hostId);
                  return { uri, name: read.name, complete };
                } catch (error) {
                  if (!(isEditorError(error) && error.code === 'E_CANCELLED')) {
                    report(error);
                  }
                  throw error;
                }
              },
            }),
          );
        }
      : null,
  });

  // The editor's own element, inside the host's: a shadow root can only be
  // attached once, and the host may mount again into the same element.
  const host = document.createElement('div');
  host.style.display = 'block';
  host.style.width = '100%';
  host.style.height = '100%';
  element.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  addStyles(shadow);
  const container = document.createElement('div');
  container.style.height = '100%';
  shadow.append(container);

  const removeFonts = loadEditorFonts(config.assetsUrl ?? '/stellar/');
  // Edit video opens at once: every video shows as a placeholder on the
  // timeline while it loads (services.incoming), in the host's order.
  const views = createViewStore({ name: 'making' });
  services.incoming.getState().start(
    inputs.map(input => ({
      id: input.id,
      name: input.name,
      thumbnail: input.thumbnailUrl ?? null,
      durationSec: input.durationSec ?? null,
    })),
  );
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <EditorRoot
        services={services}
        views={views}
        theme={config.theme ?? 'night'}
        onClose={onClose}
      />
    </StrictMode>,
  );

  if (songInputs.length > 0) {
    // Your songs are read once the edit is made, one at a time, so they
    // don't slow down making it.
    const stop = services.maker.subscribe(state => {
      if (state.status !== 'made') return;
      stop();
      void (async () => {
        for (const [i, input] of songInputs.entries()) {
          if (destroyed) return;
          await addSong(startSongs[i], input, {}).catch(reportSong);
        }
      })();
    });
  }

  // Each video on its own, as soon as it's in (no waiting for the others):
  // the first one starts making the edit; each later one joins the run
  // while it reads, or, once the edit is made, adds its highlights in place
  // (the user's changes stay).
  /** The host's place of each video read, by uri (the edit keeps that order). */
  const rankByUri = new Map<string, number>();
  const rankOf = (uri: string): number =>
    rankByUri.get(uri) ?? Number.MAX_SAFE_INTEGER;
  /** Videos read, in the host's order. */
  const handed = (): string[] =>
    [...rankByUri.keys()].sort((a, b) => rankOf(a) - rankOf(b));
  const makeOptions = {
    order: 'given' as const,
    mode: config.type ?? 'reel',
    rankOf,
  };
  let started = false;
  /** Read while the edit was being cut and saved: added once it is made. */
  const late: string[] = [];

  const handOver = (uri: string): void => {
    const maker = services.maker.getState();
    if (!started) {
      started = true;
      // Sets status 'reading' at once.
      void maker.start([uri], makeOptions);
      applyConfig(services, config);
      return;
    }
    if (maker.add(uri)) return;
    if (maker.status === 'made') {
      void services.adder.addVideos([uri]);
    } else if (maker.status === 'failed') {
      // Nothing came of the videos so far: make it again with this one too.
      void maker.start(handed(), makeOptions);
    } else {
      late.push(uri);
    }
  };
  const stopLate = services.maker.subscribe(state => {
    if (late.length === 0) return;
    if (state.status === 'made') {
      void services.adder.addVideos(late.splice(0));
    } else if (state.status === 'failed') {
      late.length = 0;
      void services.maker.getState().start(handed(), makeOptions);
    }
  });

  /** Why the first video failed (the close reason when they all do). */
  let firstFailure: unknown = null;
  /** Every video failed (none read, none loading): nothing to edit. */
  const closeIfNoneLeft = (): boolean => {
    const { videos } = services.incoming.getState();
    if (videos.some(v => v.status !== 'failed')) return false;
    onClose({
      reason: 'failed',
      error: isEditorError(firstFailure)
        ? firstFailure
        : new EditorError('E_URI_ACCESS', 'None of the videos could be read.'),
    });
    return true;
  };

  /**
   * A video read while it downloads: once it's all in, its uri reads the
   * finished file. If the download stops, the video is forgotten (so a
   * Retry downloads it again) and the promise rejects with why.
   */
  const whenDownloaded = async (
    uri: string,
    complete: Promise<Blob> | undefined,
  ): Promise<void> => {
    if (!complete) return;
    try {
      services.mediaLibrary.replace(uri, await complete);
    } catch (error) {
      services.mediaLibrary.remove(uri);
      throw error;
    }
  };
  /** Not worth telling anyone: the editor closed, or the user cancelled. */
  const quiet = (error: unknown): boolean =>
    destroyed || (isEditorError(error) && error.code === 'E_CANCELLED');

  const loadOne = async (input: HostInput, i: number): Promise<void> => {
    const incoming = services.incoming;
    try {
      const read = await readInput(input, {
        signal: aborter.signal,
        maxFileSizeBytes: limits.maxFileSizeBytes,
        onProgress: fraction =>
          incoming.getState().setProgress(input.id, fraction),
        // Analysed while it downloads (a few frames in, a few analysed).
        stream: true,
      });
      const uri = await services.mediaLibrary.add({
        file: read.file,
        name: read.name,
        id: stableIds[i],
      });
      whenDownloaded(uri, read.complete).catch((error: unknown) => {
        if (quiet(error)) return;
        firstFailure ??= error;
        incoming.getState().fail(input.id);
        if (!closeIfNoneLeft()) report(error);
      });
      await checkLength(uri, input);
      if (destroyed) return;
      if (input.hostId) hostIds.set(uri, input.hostId);
      rankByUri.set(uri, input.index);
      services.chosen.getState().add([{ uri, name: read.name }]);
      if (input.thumbnailUrl) {
        services.chosen.getState().setThumbnail(uri, input.thumbnailUrl);
      }
      incoming.getState().hand(input.id, uri);
      handOver(uri);
    } catch (error) {
      if (destroyed) return;
      if (isEditorError(error) && error.code === 'E_CANCELLED') return;
      firstFailure ??= error;
      incoming.getState().fail(input.id);
      // The last one to fail closes the editor with its error; one failing
      // while others load is reported and waits on its tile (Retry / Remove).
      if (!closeIfNoneLeft()) report(error);
    }
  };

  services.incoming.setState({
    retry: id => {
      const i = inputs.findIndex(input => input.id === id);
      if (i < 0) return;
      services.incoming.getState().again(id);
      void loadOne(inputs[i], i);
    },
    remove: id => {
      const { videos } = services.incoming.getState();
      services.incoming.setState({ videos: videos.filter(v => v.id !== id) });
      closeIfNoneLeft();
    },
  });
  inputs.forEach((input, i) => void loadOne(input, i));

  return {
    export() {
      if (destroyed) return;
      views.setState({ exportAsked: true });
    },
    requestClose() {
      if (destroyed || closed) return Promise.resolve(true);
      return requestClose(views, onClose);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      aborter.abort();
      stopLate();
      services.maker.getState().cancel();
      root.unmount();
      services.disposeMedia();
      services.hostMusic.clear();
      services.mediaLibrary.clear();
      removeFonts();
      host.remove();
    },
  };
}

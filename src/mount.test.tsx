import { waitFor } from '@testing-library/react';
import { isEditorError, type EditorError } from './errors';
import { createStellarEditor } from './mount';

// jsdom can't decode video: a file's length is its byte count, in minutes.
vi.mock('./media/probe/probe', () => ({
  probeBlob: (file: Blob) =>
    Promise.resolve({ durationSec: file.size * 60, width: 1920, height: 1080 }),
}));

vi.mock('./editor/host/fonts', () => ({
  loadEditorFonts: () => () => undefined,
}));

const video = (): File => new File(['x'], 'a.mp4', { type: 'video/mp4' });

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

const WEBCODECS = [
  'VideoDecoder',
  'VideoEncoder',
  'AudioDecoder',
  'AudioEncoder',
  'OffscreenCanvas',
  'Worker',
];

describe('createStellarEditor', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says when the browser can’t run it', () => {
    const error = errorOf(() =>
      createStellarEditor(document.createElement('div'), { files: [video()] }),
    );
    expect(isEditorError(error) && error.code).toBe('E_UNSUPPORTED_BROWSER');
  });

  describe('with WebCodecs', () => {
    beforeEach(() => {
      for (const name of WEBCODECS) vi.stubGlobal(name, function Stub() {});
    });

    it('needs at least one video', () => {
      const error = errorOf(() =>
        createStellarEditor(document.createElement('div'), { files: [] }),
      );
      expect(isEditorError(error) && error.code).toBe('E_NO_FILES');
    });

    it('takes at most the limit, which the host may lower', () => {
      const element = document.createElement('div');
      const error = errorOf(() =>
        createStellarEditor(element, {
          files: [video(), video(), video()],
          config: { limits: { maxFiles: 2 } },
        }),
      );
      expect(isEditorError(error) && error.code).toBe('E_TOO_MANY_FILES');
      expect(element.childElementCount).toBe(0);
    });

    it('refuses a plain http URL without showing it', () => {
      const error = errorOf(() =>
        createStellarEditor(document.createElement('div'), {
          files: [{ type: 'url', id: 'cloud-1', url: 'http://x.test/a.mp4' }],
        }),
      );
      expect(isEditorError(error) && error.code).toBe('E_INVALID_INPUT');
      expect(isEditorError(error) && error.inputId).toBe('cloud-1');
      expect(String(error)).not.toContain('x.test');
    });

    it('opens the timeline at once: a tile per video while it loads', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const onClose = vi.fn();
      let progress: ((fraction: number) => void) | undefined;
      const editor = createStellarEditor(host, {
        files: [
          {
            type: 'loader',
            id: 'slow',
            name: 'slow.mp4',
            thumbnailUrl: 'https://host.test/slow.jpg',
            load: (_signal, onProgress) => {
              progress = onProgress;
              return new Promise<Blob>(() => undefined); // still downloading
            },
          },
          {
            type: 'loader',
            id: 'broken',
            name: 'broken.mp4',
            load: () => Promise.reject(new Error('offline')),
          },
        ],
        onClose,
      });
      const find = (selector: string): Element | null =>
        host.firstElementChild?.shadowRoot?.querySelector(selector) ?? null;
      await waitFor(() =>
        expect(find('[aria-label="Adding slow.mp4"]')).not.toBeNull(),
      );
      const tile = find('[aria-label="Adding slow.mp4"]');
      expect(tile?.querySelector('img')?.getAttribute('src')).toBe(
        'https://host.test/slow.jpg',
      );
      progress?.(0.45);
      await waitFor(() => expect(tile?.textContent).toContain('Loading 45%'));
      // The other one failed: its tile waits for Retry / Remove.
      await waitFor(() =>
        expect(find('[aria-label="Couldn’t read broken.mp4"]')).not.toBeNull(),
      );
      expect(onClose).not.toHaveBeenCalled();
      editor.destroy();
      host.remove();
    });

    it('leaves out a video longer than maxDurationSec', async () => {
      const errors: EditorError[] = [];
      const onClose = vi.fn();
      const editor = createStellarEditor(document.createElement('div'), {
        files: [{ type: 'file', id: 'long', file: new File(['xxx'], 'l.mp4') }],
        config: { limits: { maxDurationSec: 120 } },
        onError: error => errors.push(error),
        onClose,
      });
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      const event = onClose.mock.calls[0]?.[0] as {
        reason: string;
        error?: EditorError;
      };
      expect(event.reason).toBe('failed');
      expect(event.error?.code).toBe('E_FILE_TOO_LARGE');
      expect(event.error?.inputId).toBe('long');
      expect(event.error?.message).toContain('120 seconds');
      expect(errors).toEqual([]);
      editor.destroy();
    });
  });
});

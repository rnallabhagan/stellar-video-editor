import { isEditorError } from './errors';
import { createStellarEditor } from './mount';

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
  });
});

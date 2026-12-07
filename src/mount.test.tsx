import { createStellarEditor } from './mount';
import { isEditorError } from './errors';

const video = (): File => new File(['x'], 'a.mp4', { type: 'video/mp4' });

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

describe('createStellarEditor input checks', () => {
  it('needs at least one video', () => {
    const error = errorOf(() =>
      createStellarEditor(document.createElement('div'), { files: [] }),
    );
    expect(isEditorError(error) && error.code).toBe('E_NO_FILES');
  });

  it('takes at most 20 videos', () => {
    const files = Array.from({ length: 21 }, video);
    const error = errorOf(() =>
      createStellarEditor(document.createElement('div'), { files }),
    );
    expect(isEditorError(error) && error.code).toBe('E_TOO_MANY_FILES');
  });

  it('says remote inputs are not supported yet, with the input id', () => {
    const error = errorOf(() =>
      createStellarEditor(document.createElement('div'), {
        files: [{ type: 'url', id: 'cloud-1', url: 'https://x.test/a.mp4' }],
      }),
    );
    expect(isEditorError(error) && error.code).toBe('E_INVALID_INPUT');
    expect(isEditorError(error) && error.inputId).toBe('cloud-1');
    expect(String(error)).not.toContain('x.test');
  });
});

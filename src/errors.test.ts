import { EditorError, isEditorError } from './errors';

describe('EditorError', () => {
  it('carries code, inputId and cause', () => {
    const cause = new Error('network');
    const error = new EditorError('E_URI_ACCESS', 'Could not read video', {
      inputId: 'clip-1',
      cause,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('EditorError');
    expect(error.code).toBe('E_URI_ACCESS');
    expect(error.inputId).toBe('clip-1');
    expect(error.cause).toBe(cause);
  });

  it('leaves inputId undefined when not given', () => {
    const error = new EditorError('E_NO_FILES', 'No videos');
    expect(error.inputId).toBeUndefined();
  });
});

describe('isEditorError', () => {
  it('accepts editor errors and rejects others', () => {
    expect(isEditorError(new EditorError('E_OOM', 'Out of memory'))).toBe(true);
    expect(isEditorError(new Error('x'))).toBe(false);
    expect(isEditorError({ name: 'EditorError', code: 'E_OOM' })).toBe(false);
  });
});

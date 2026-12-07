import type { EditorErrorCode } from './types';

export interface EditorErrorOptions {
  /** The `id` of the host input this error is about, if any. */
  inputId?: string;
  cause?: unknown;
}

/**
 * Every error the editor reports to the host.
 * Messages never contain URLs, headers or tokens.
 */
export class EditorError extends Error {
  override readonly name = 'EditorError';
  readonly code: EditorErrorCode;
  readonly inputId?: string;

  constructor(
    code: EditorErrorCode,
    message: string,
    options: EditorErrorOptions = {},
  ) {
    super(message, { cause: options.cause });
    this.code = code;
    this.inputId = options.inputId;
  }
}

/** Type guard that also works across bundle copies (checks the shape, not the class). */
export function isEditorError(value: unknown): value is EditorError {
  return (
    value instanceof Error &&
    value.name === 'EditorError' &&
    typeof (value as { code?: unknown }).code === 'string'
  );
}

import type { StellarMediaErrorCode } from 'stellar-core/types/media';

/**
 * A failed media call, with the contract's error code (CLAUDE.md §6.1),
 * the same codes the phone's native module rejects with.
 */
export class MediaError extends Error {
  readonly code: StellarMediaErrorCode;

  constructor(code: StellarMediaErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'MediaError';
    this.code = code;
  }
}

/** The contract error code a rejected call carries, if any. */
export function errorCodeOf(error: unknown): StellarMediaErrorCode | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { code: unknown };
    if (typeof code === 'string' && code.startsWith('E_')) {
      return code as StellarMediaErrorCode;
    }
  }
  return null;
}

/** For engine methods whose phase hasn't been built yet. */
export function notYet(method: string): MediaError {
  return new MediaError(
    'E_UNSUPPORTED_CODEC',
    `${method} isn’t available in the browser yet.`,
  );
}

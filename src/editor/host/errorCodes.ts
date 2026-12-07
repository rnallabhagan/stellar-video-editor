import type { StellarMediaErrorCode } from 'stellar-core/types/media';
import { EditorError } from '../../errors';
import type { EditorErrorCode } from '../../types';

/** The host's error code for a media layer code (the media layer has a few the host never sees). */
export function editorCodeOf(
  code: StellarMediaErrorCode | null,
): EditorErrorCode {
  switch (code) {
    case 'E_URI_ACCESS':
    case 'E_DECODE':
    case 'E_UNSUPPORTED_CODEC':
    case 'E_CANCELLED':
    case 'E_RENDER':
    case 'E_OOM':
      return code;
    case 'E_TIMEOUT':
      return 'E_STALLED';
    case 'E_STORAGE':
      return 'E_RENDER';
    default:
      return 'E_DECODE';
  }
}

/** Why making the video failed, as the error the host is given. */
export function makingError(making: {
  failure: 'noneReadable' | 'noMoments' | null;
  lastErrorCode: StellarMediaErrorCode | null;
}): EditorError {
  return making.failure === 'noMoments'
    ? new EditorError(
        'E_NO_MOMENTS',
        'There isn’t enough in these videos to make one.',
      )
    : new EditorError(
        editorCodeOf(making.lastErrorCode),
        'None of the videos could be read.',
      );
}

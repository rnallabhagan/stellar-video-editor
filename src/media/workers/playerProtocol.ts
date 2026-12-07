import type { StellarMediaErrorCode } from 'stellar-core/types/media';
import type { Timeline } from 'stellar-core/types/timeline';
import type { ClockPoint } from '../player/audioOut';
import type { PlaybackStats } from '../player/playback';

/** Messages to the player worker (it owns the canvas and the decoders). */
export type PlayerRequest =
  | { type: 'init'; canvas: OffscreenCanvas }
  | {
      type: 'load';
      id: number;
      /** As the phone's renderers get it (stellar-core `forNative`). */
      timeline: Timeline;
      /** The clips' files by uri. */
      files: Record<string, Blob>;
      /** Output size: the edit's shape at preview quality. */
      width: number;
      height: number;
    }
  | { type: 'seek'; id: number; sec: number }
  /** Play from [fromSec], the picture following the sound's [clock]. */
  | {
      type: 'play';
      id: number;
      fromSec: number;
      clock: ClockPoint;
      /** Record when each frame was shown (checking sync). */
      trace?: boolean;
    }
  /** A newer reading of the sound's clock while playing. */
  | { type: 'clock'; clock: ClockPoint }
  | { type: 'pause'; id: number };

/** Messages from the player worker. */
export type PlayerResponse =
  | { type: 'loaded'; id: number; durationSec: number }
  /** The frame at [sec] is on the canvas ([skipped]: a newer seek replaced it). */
  | { type: 'shown'; id: number; sec: number; skipped: boolean }
  | { type: 'playing'; id: number }
  | { type: 'paused'; id: number; sec: number; stats: PlaybackStats }
  /** Played to the end (not an answer to a request). */
  | { type: 'ended'; id: 0; stats: PlaybackStats }
  | {
      type: 'error';
      id: number;
      code: StellarMediaErrorCode;
      message: string;
    };

import { useRef } from 'react';
import type { PickedVideo } from '../app/services';
import { useServices } from '../app/servicesContext';

/** What one Add clips brought in, for its toast. */
export type AddedSummary = {
  /** Moments that joined the edit. */
  added: number;
  /** Videos that couldn't be downloaded or read (their tiles stay, failed). */
  unreadable: number;
  /** Videos already in the edit (left out). */
  same: number;
};

export type AddVideos = {
  /** Asks the host for more videos; null when the host can't hand any over. */
  open: (() => void) | null;
  /**
   * Downloads a tile's video again after its download failed. False when
   * [id] isn't such a tile (the clip adder retries the analysis instead).
   */
  retry: (id: string) => boolean;
};

/** Placeholder uris for videos not downloaded yet (never a real uri). */
let picks = 0;

/**
 * Add clips: the host hands the videos over (its `onRequestFiles`); the
 * editor never opens a file picker of its own. Each picked video gets a
 * tile on the timeline at once: "45% Loading" while it downloads, then
 * "45% Analysing" on the same bar, then its highlights join the edit.
 * The editor stays usable throughout. [onDone] gets the totals once every
 * picked video has joined or failed.
 */
export function useAddVideos(
  onDone: (summary: AddedSummary) => void,
): AddVideos {
  const { requestVideos, chosen, pending, adder, edit } = useServices();
  /** Tiles whose download failed: what to download again on Retry. */
  const downloads = useRef(new Map<string, PickedVideo>());

  /** One video, from its tile to the edit: moments added, or what went wrong. */
  const bring = async (
    id: string,
    video: PickedVideo,
  ): Promise<number | 'failed' | 'same'> => {
    let read: Awaited<ReturnType<PickedVideo['read']>>;
    try {
      // "45% Loading", and once it's being analysed, the fainter bar.
      read = await video.read(fraction =>
        pending.getState().setDownload(id, fraction),
      );
    } catch {
      downloads.current.set(id, video);
      pending.getState().fail(id);
      return 'failed';
    }
    downloads.current.delete(id);
    // A download that stops part way: the analysis fails with it; Retry
    // downloads it again.
    let stopped = false;
    read.complete.catch(() => {
      stopped = true;
      downloads.current.set(id, video);
      pending.getState().fail(id);
    });
    // The same file picked again has the same uri (mediaLibrary).
    const already =
      edit.getState().signals.some(x => x.uri === read.uri) ||
      pending.getState().pending.some(p => p.id !== id && p.uri === read.uri);
    if (already) {
      pending.getState().remove(id);
      return 'same';
    }
    chosen.getState().add([read]);
    if (video.thumbnail) {
      chosen.getState().setThumbnail(read.uri, video.thumbnail);
    }
    const got = await adder.addPending(id, read.uri);
    if (stopped) pending.getState().fail(id); // after the adder's own end
    return got === null || stopped ? 'failed' : got;
  };

  return {
    open: requestVideos
      ? () => {
          void requestVideos()
            .then(async picked => {
              if (picked.length === 0) return;
              const ids = pending.getState().start(
                picked.map(() => `picking:${(picks += 1)}`),
                picked.map(v => ({
                  name: v.name,
                  thumbnail: v.thumbnail,
                  stage: 'loading' as const,
                })),
              );
              const results = await Promise.all(
                picked.map((video, i) => bring(ids[i], video)),
              );
              onDone({
                added: results.reduce<number>(
                  (sum, r) => sum + (typeof r === 'number' ? r : 0),
                  0,
                ),
                unreadable: results.filter(r => r === 'failed').length,
                same: results.filter(r => r === 'same').length,
              });
            })
            .catch(() => undefined);
        }
      : null,
    retry: id => {
      const video = downloads.current.get(id);
      if (!video) return false;
      pending.getState().retry(id, 'loading');
      void bring(id, video);
      return true;
    },
  };
}

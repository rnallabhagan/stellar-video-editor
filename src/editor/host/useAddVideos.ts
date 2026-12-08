import { useServices } from '../app/servicesContext';
import { endAdding } from './hostPick';

export type AddVideos = {
  /** Asks the host for more videos; null when the host can't hand any over. */
  open: (() => void) | null;
};

/**
 * Add clips: the host hands the videos over (its `onRequestFiles`); the
 * editor never opens a file picker of its own. The editor stays covered
 * (Adding N clips…) from the host's answer until [onAdded] settles: every
 * picked video has joined the edit or failed.
 */
export function useAddVideos(
  onAdded: (videos: { uri: string; name: string }[]) => Promise<void>,
): AddVideos {
  const { requestVideos, chosen, hostPick } = useServices();
  if (!requestVideos) return { open: null };
  return {
    open: () => {
      void requestVideos()
        .then(added => {
          if (added.length === 0) return;
          chosen.getState().add(added);
          return onAdded(added);
        })
        .catch(() => undefined)
        .finally(() => endAdding(hostPick));
    },
  };
}

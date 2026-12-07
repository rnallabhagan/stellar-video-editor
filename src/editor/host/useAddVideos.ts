import { useServices } from '../app/servicesContext';

export type AddVideos = {
  /** Asks the host for more videos; null when the host can't hand any over. */
  open: (() => void) | null;
};

/**
 * Add clips: the host hands the videos over (its `onRequestFiles`); the
 * editor never opens a file picker of its own.
 */
export function useAddVideos(
  onAdded: (videos: { uri: string; name: string }[]) => void,
): AddVideos {
  const { requestVideos, chosen } = useServices();
  if (!requestVideos) return { open: null };
  return {
    open: () => {
      void requestVideos().then(added => {
        if (added.length === 0) return;
        chosen.getState().add(added);
        onAdded(added);
      });
    },
  };
}

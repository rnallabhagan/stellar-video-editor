/**
 * Temporary: Add clips opens a plain file input. Replaced by the host's
 * `onRequestFiles` callback.
 */
import { useRef, type ReactElement } from 'react';
import { useServices } from '../app/servicesContext';

const VIDEO_ACCEPT =
  'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm';

export type AddVideos = {
  open: () => void;
  takeDrop: (data: DataTransfer) => void;
  input: ReactElement;
};

export function useAddVideos(
  onAdded: (videos: { uri: string; name: string }[]) => void,
  testId = 'add-videos-input',
): AddVideos {
  const { mediaLibrary, chosen } = useServices();
  const inputRef = useRef<HTMLInputElement>(null);

  const take = (files: File[]): void => {
    const videos = files.filter(
      f => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name),
    );
    if (videos.length === 0) return;
    void Promise.all(videos.map(file => mediaLibrary.add({ file }))).then(
      uris => {
        const added = uris.map((uri, i) => ({ uri, name: videos[i].name }));
        chosen.getState().add(added);
        onAdded(added);
      },
    );
  };

  return {
    open: () => inputRef.current?.click(),
    takeDrop: data => take(Array.from(data.files)),
    input: (
      <input
        ref={inputRef}
        type="file"
        accept={VIDEO_ACCEPT}
        multiple
        hidden
        data-testid={testId}
        onChange={event => {
          take(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = '';
        }}
      />
    ),
  };
}

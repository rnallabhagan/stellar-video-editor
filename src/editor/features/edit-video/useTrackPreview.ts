import { isRemote } from 'stellar-media-web';
import { useEffect, useRef, useState } from 'react';
import { musicStartOf } from 'stellar-core/engine/beats';
import { getTrack } from 'stellar-core/catalog/music/tracks';
import { useServices } from '../../app/servicesContext';

/**
 * Plays a preview of a bundled track from its first downbeat, one at a
 * time; [toggle] again (or unmounting) stops it.
 */
export function useTrackPreview(): {
  playing: string | null;
  toggle: (trackId: string) => void;
} {
  const { resolveMediaFile } = useServices();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = (): void => {
    const a = audio.current;
    if (a) {
      a.pause();
      URL.revokeObjectURL(a.src);
    }
    audio.current = null;
    setPlaying(null);
  };
  useEffect(() => stop, []);

  const toggle = (id: string): void => {
    if (playing === id) {
      stop();
      return;
    }
    stop();
    setPlaying(id);
    const track = getTrack(id);
    resolveMediaFile(track.audioUri)
      .then(file => {
        // Music is bundled with the editor, so always a local file.
        if (isRemote(file)) throw new Error('Music must be a local file.');
        const a = new Audio(URL.createObjectURL(file));
        a.currentTime = musicStartOf(track);
        a.onended = () => setPlaying(p => (p === id ? null : p));
        audio.current = a;
        return a.play();
      })
      .catch(() => setPlaying(p => (p === id ? null : p)));
  };
  return { playing, toggle };
}

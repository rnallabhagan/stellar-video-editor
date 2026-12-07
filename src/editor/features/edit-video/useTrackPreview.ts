import { isRemote } from 'stellar-media-web';
import { useEffect, useRef, useState } from 'react';
import { musicStartOf } from 'stellar-core/engine/beats';
import { getTrack } from 'stellar-core/catalog/music/tracks';
import { useServices } from '../../app/servicesContext';

/**
 * Plays a preview of a track from its start point, one at a time;
 * [toggle] again (or unmounting) stops it. A host song on a URL plays
 * from the URL when it needs no headers; otherwise it is read once
 * (songs are at most 100 MB).
 */
export function useTrackPreview(): {
  playing: string | null;
  toggle: (trackId: string) => void;
} {
  const { resolveMediaFile } = useServices();
  const audio = useRef<HTMLAudioElement | null>(null);
  /** The track asked for last: a slower earlier load is dropped. */
  const wanted = useRef<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = (): void => {
    wanted.current = null;
    const a = audio.current;
    if (a) {
      a.pause();
      if (a.src.startsWith('blob:')) URL.revokeObjectURL(a.src);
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
    wanted.current = id;
    setPlaying(id);
    const track = getTrack(id);
    resolveMediaFile(track.audioUri)
      .then(async file => {
        let src: string;
        if (!isRemote(file)) src = URL.createObjectURL(file);
        else if (file.playableUrl) src = file.playableUrl;
        else {
          const bytes = await file.reader.read(0, file.size);
          src = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
        }
        if (wanted.current !== id) {
          if (src.startsWith('blob:')) URL.revokeObjectURL(src);
          return;
        }
        const a = new Audio(src);
        a.currentTime = musicStartOf(track);
        a.onended = () => setPlaying(p => (p === id ? null : p));
        audio.current = a;
        await a.play();
      })
      .catch(() => setPlaying(p => (p === id ? null : p)));
  };
  return { playing, toggle };
}

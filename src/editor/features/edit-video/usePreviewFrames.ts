import { useEffect, useState } from 'react';
import type { PreviewFrames } from 'stellar-media-web';

/** An image ready to draw: decoded where the browser can, else loaded. */
function whenReady(img: HTMLImageElement): Promise<void> {
  if (typeof img.decode === 'function') return img.decode();
  return new Promise((resolve, reject) => {
    if (img.complete && img.naturalWidth > 0) resolve();
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => reject(new Error('still')), {
      once: true,
    });
  });
}

/** The four stills as images, once they have all loaded (null before). */
export function usePreviewFrames(
  srcs: readonly (string | null | undefined)[],
): PreviewFrames | null {
  const key = srcs.join('|');
  const [loaded, setLoaded] = useState<{
    key: string;
    frames: PreviewFrames;
  } | null>(null);
  useEffect(() => {
    if (srcs.length !== 4 || srcs.some(s => !s)) return;
    let live = true;
    const images = srcs.map(src => {
      const img = new Image();
      img.src = src as string;
      return img;
    });
    void Promise.all(images.map(whenReady)).then(
      () => {
        if (!live) return;
        const [a0, a1, b0, b1] = images;
        setLoaded({ key, frames: { a: [a0, a1], b: [b0, b1] } });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
    // The key stands for the sources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return loaded?.key === key ? loaded.frames : null;
}

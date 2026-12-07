import { useCallback, useEffect, useState, type ReactElement } from 'react';
import styles from './Toast.module.css';

const SHOW_MS = 4000;

/**
 * A short message at the bottom of the screen ("Edit deleted"), also read
 * out by screen readers. Returns the element to render and `show`.
 */
export function useToast(): [ReactElement, (message: string) => void] {
  const [message, setMessage] = useState<{ text: string; id: number } | null>(
    null,
  );

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const show = useCallback((text: string) => {
    setMessage({ text, id: Date.now() });
  }, []);

  const element = (
    <div className={styles.region} role="status" aria-live="polite">
      {message ? (
        <p key={message.id} className={styles.toast}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
  return [element, show];
}

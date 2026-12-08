import {
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { usePhone } from '../app/frame';
import { deepActiveElement } from '../platform/activeElement';
import styles from './Dialog.module.css';

interface DialogProps {
  title: string;
  /** Extra text under the title (read out with it). */
  description?: string;
  children: ReactNode;
  /** Escape, the backdrop or a Cancel button. */
  onClose: () => void;
  /** Room for a table (the keyboard shortcuts): 930 wide. */
  wide?: boolean;
  /**
   * Hides the dialog for a while (the host's picker is open above the
   * editor): a modal dialog would make the whole page inert, the host's
   * picker too. It comes back, modal again, when this turns false.
   */
  stepAside?: boolean;
}

/**
 * A modal dialog on the browser's own <dialog>: it traps focus, Escape
 * closes it, and focus returns to what opened it. Rendered only while open.
 */
export function Dialog({
  title,
  description,
  children,
  onClose,
  wide = false,
  stepAside = false,
}: DialogProps): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const phone = usePhone();
  const phoneRef = useRef(phone);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = deepActiveElement();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', ''); // older test DOMs
    // A phone: the sheet itself takes focus, so a text field in it doesn't
    // open the on-screen keyboard over it before the user asks.
    if (phoneRef.current) dialog.focus();
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || typeof dialog.showModal !== 'function') return;
    if (stepAside && dialog.open) dialog.close();
    else if (!stepAside && !dialog.open) dialog.showModal();
  }, [stepAside]);

  return (
    <dialog
      ref={ref}
      className={wide ? `${styles.dialog} ${styles.wide}` : styles.dialog}
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        // A click on the backdrop (the dialog itself, outside its content).
        if (event.target === ref.current) onClose();
      }}
    >
      <div className={styles.content}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {description ? (
          <p id={descriptionId} className={styles.description}>
            {description}
          </p>
        ) : null}
        {children}
      </div>
    </dialog>
  );
}

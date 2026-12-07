import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react';
import styles from './Button.module.css';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary = the one garnet button on a screen (web design doc). */
  variant?: 'primary' | 'secondary';
  children: ReactNode;
}

export function Button({
  variant = 'secondary',
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps): ReactElement {
  const classes = [styles.button, styles[variant], className]
    .filter(Boolean)
    .join(' ');
  return (
    <button {...rest} type={type} className={classes}>
      {children}
    </button>
  );
}

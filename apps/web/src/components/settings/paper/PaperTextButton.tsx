import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import styles from './PaperTextButton.module.css';

/** A button of a phone's screens that is its words, in the accent: Back, Import…, Export…. */
export function PaperTextButton({
  icon,
  children,
  ref,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'> & {
  icon: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button ref={ref} type="button" className={styles.button} {...props}>
      {icon}
      {children}
    </button>
  );
}

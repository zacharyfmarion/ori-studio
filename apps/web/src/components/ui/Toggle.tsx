import * as Switch from '@radix-ui/react-switch';
import type { ComponentPropsWithoutRef } from 'react';
import styles from './Toggle.module.css';

export interface ToggleProps extends Omit<
  ComponentPropsWithoutRef<typeof Switch.Root>,
  'checked' | 'onCheckedChange' | 'onChange'
> {
  /** On, off, or `mixed`: it stands for several things, some on and some off. */
  checked: boolean | 'mixed';
  onChange: (checked: boolean) => void;
}

/** What Radix's switch cannot say of itself, over what it does. */
const MIXED = { role: 'checkbox', 'aria-checked': 'mixed', 'data-state': 'mixed' } as const;

/**
 * The app's switch. `mixed`, it stands halfway, and a press turns them all on.
 * It is announced as a checkbox while it does: a switch is only ever on or off
 * (ARIA has no mixed one), and a checkbox can be partly checked.
 */
export function Toggle({ checked, onChange, className = '', ...props }: ToggleProps) {
  return (
    <Switch.Root
      checked={checked === true}
      onCheckedChange={onChange}
      className={`${styles.toggle} ${className}`.trim()}
      {...(checked === 'mixed' ? MIXED : {})}
      {...props}
    >
      <Switch.Thumb className={styles.thumb} />
    </Switch.Root>
  );
}

Toggle.displayName = 'Toggle';

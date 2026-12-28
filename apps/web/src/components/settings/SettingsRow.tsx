import type { ReactNode } from 'react';
import styles from './SettingsRow.module.css';

export interface SettingsRowProps {
  label: ReactNode;
  /** Ties the label to the control: the control's id, or the id the control is labelled by. */
  htmlFor?: string;
  labelId?: string;
  /** What it does, under the label. Omit it for a label that says it all. */
  description?: ReactNode;
  descriptionId?: string;
  /** The control, at the row's end. A row without one only says something. */
  children?: ReactNode;
  /** On a phone the control takes a line of its own: one with words in it, a choice of a few. */
  stacked?: boolean;
  disabled?: boolean;
  /** A press anywhere on the row, for a control that a press on its label should work too. */
  onClick?: () => void;
  'data-testid'?: string;
}

/** One setting, a row of a card: what it is, and its control. */
export function SettingsRow({
  label,
  htmlFor,
  labelId,
  description,
  descriptionId,
  children,
  stacked = false,
  disabled = false,
  onClick,
  'data-testid': testId,
}: SettingsRowProps) {
  return (
    <div
      className={styles.row}
      data-settings-row=""
      data-stacked={stacked || undefined}
      data-disabled={disabled || undefined}
      data-pressable={onClick ? '' : undefined}
      data-testid={testId}
      onClick={onClick}
    >
      <span className={styles.copy}>
        {htmlFor ? (
          <label className={styles.label} htmlFor={htmlFor} id={labelId}>
            {label}
          </label>
        ) : (
          <span className={styles.label} id={labelId}>
            {label}
          </span>
        )}
        {description !== undefined && (
          <span className={styles.description} id={descriptionId}>
            {description}
          </span>
        )}
      </span>
      {children !== undefined && <span className={styles.control}>{children}</span>}
    </div>
  );
}

import { useId } from 'react';
import styles from './SettingsChoiceRow.module.css';

/** One of a few, each a sentence too long for a segment: radios in a row of a settings card. */
export function SettingsChoiceRow<T extends string>({
  name,
  label,
  description,
  options,
  value,
  onChange,
}: {
  /** The radios' group, as the browser knows it. */
  name: string;
  /** What is being chosen, for assistive tech: the group's heading says it to everyone else. */
  label: string;
  description?: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const descriptionId = useId();
  return (
    <div
      className={styles.row}
      role="radiogroup"
      aria-label={label}
      aria-describedby={description === undefined ? undefined : descriptionId}
    >
      {options.map((option) => (
        <label key={option.value} className={styles.option}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
      {description !== undefined && (
        <p className={styles.description} id={descriptionId}>
          {description}
        </p>
      )}
    </div>
  );
}

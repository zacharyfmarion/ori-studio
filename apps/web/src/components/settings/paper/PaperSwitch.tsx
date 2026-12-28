import { useId } from 'react';
import { Toggle } from '../../ui/Toggle';
import styles from './PaperSwitch.module.css';

/** Something of a style that is on or off: a line of Settings ▸ Paper's sidebar, its switch at the end. */
export function PaperSwitch({
  label,
  note,
  checked,
  onChange,
}: {
  label: string;
  note?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    // A press on the words too. Not a `<label>`: around a switch that is a button it counts twice.
    <div className={styles.line} onClick={() => onChange(!checked)}>
      <span className={styles.copy}>
        <span className={styles.label} id={`${id}-label`}>
          {label}
        </span>
        {note !== undefined && (
          <span className={styles.note} id={`${id}-note`}>
            {note}
          </span>
        )}
      </span>
      <Toggle
        checked={checked}
        onChange={onChange}
        aria-labelledby={`${id}-label`}
        aria-describedby={note === undefined ? undefined : `${id}-note`}
        onClick={(event) => event.stopPropagation()}
      />
    </div>
  );
}

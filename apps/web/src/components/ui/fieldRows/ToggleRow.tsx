import { useId, type ReactNode } from 'react';
import { Toggle } from '../Toggle';
import { FieldRow } from './FieldRow';
import styles from './ToggleRow.module.css';

export function ToggleRow({
  label,
  help,
  note,
  noteKind,
  checked,
  inherited,
  disabled,
  refused = false,
  nested,
  title,
  divider,
  action,
  onChange,
  onReset,
}: {
  label: string;
  help?: string;
  /** Why the switch cannot be switched now, or what it came to, under its label, read with it (`FieldRow.note`). */
  note?: string;
  /**
   * What the note says (`FieldRow.noteKind`). An empty `status` keeps its
   * line, for one that comes and goes with the switch.
   */
  noteKind?: 'reason' | 'status';
  /** On, off, or `mixed` where the row stands for several things that differ (`Toggle`). */
  checked: boolean | 'mixed';
  /**
   * The value the row would show once reset — what it follows while nothing
   * is set. A toggle has no reset button (see `FieldRow`), so while `onReset`
   * is passed, switching to this value runs `onReset` instead of `onChange`:
   * flipping an override back is how it stops being one. Passing it also
   * marks the row as one that can be overridden, which keeps a line for the
   * note whether it is showing or not (`FieldRow.overridable`).
   */
  inherited?: boolean;
  disabled?: boolean;
  /**
   * Dimmed as `disabled` is, but still focusable (`aria-disabled`): for a
   * switch a press can find it has nothing to switch, which would otherwise
   * drop the focus that press left on it.
   */
  refused?: boolean;
  nested?: boolean;
  title?: string;
  /** The rule under the row (`FieldRow.divider`). */
  divider?: boolean;
  /** A word button for what the setting works with ("Edit…"), before the switch: neither the switch nor the row moves for it. */
  action?: ReactNode;
  onChange: (checked: boolean) => void;
  /** Passed while the value is overridden; the row says so under its label. */
  onReset?: () => void;
}) {
  const noteId = useId();
  const change = (next: boolean) => {
    if (refused) return;
    if (onReset && next === inherited) onReset();
    else onChange(next);
  };
  return (
    <FieldRow
      label={label}
      help={help}
      noteId={noteId}
      note={note}
      noteKind={noteKind}
      overridable={inherited !== undefined}
      kind="toggle"
      disabled={disabled || refused}
      nested={nested}
      title={title}
      divider={divider}
      onReset={onReset}
    >
      {action && <span className={styles.action}>{action}</span>}
      <Toggle
        aria-label={label}
        aria-describedby={onReset || note ? noteId : undefined}
        aria-disabled={refused || undefined}
        checked={checked}
        disabled={disabled}
        onChange={change}
      />
    </FieldRow>
  );
}

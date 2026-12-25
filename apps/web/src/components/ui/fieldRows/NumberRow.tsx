import { useId, type Ref } from 'react';
import { NumberField, type SeveralNumbers } from '../NumberField';
import { FieldRow } from './FieldRow';

/**
 * A stepper field in a row. Commit semantics are `NumberField`'s: the draft
 * commits on blur, Enter or a step, Escape reverts, and a no-op commit is
 * skipped — which matters because a commit is usually an undo entry.
 */
export function NumberRow({
  label,
  help,
  value,
  several,
  min,
  max,
  step,
  bigStep,
  suffix,
  disabled,
  title,
  normalize,
  minChars,
  fieldRef,
  divider,
  note,
  onCommit,
  onReset,
}: {
  label: string;
  /** What the row means, behind a help mark beside its label (`FieldRow.help`). */
  help?: string;
  /** Null while there is no number to show: the field is empty (`NumberField`) — or, with `several`, says they differ. */
  value: number | null;
  /** The numbers it stands for, where the row is several things' (`NumberField.several`). */
  several?: SeveralNumbers;
  min?: number;
  max?: number;
  step?: number;
  /** What a step moves by with Shift held (`NumberField.bigStep`). */
  bigStep?: number;
  suffix?: string;
  disabled?: boolean;
  title?: string;
  normalize?: (value: number) => number;
  /** The fewest characters the number makes room for (`NumberField.minChars`), so a field whose values run longer keeps one width. */
  minChars?: number;
  /** The input itself, for a caller that puts the focus in it. */
  fieldRef?: Ref<HTMLInputElement>;
  /** The rule under the row (`FieldRow.divider`). */
  divider?: boolean;
  /** Why the number cannot be changed now, under its label, read with it (`FieldRow.note`). */
  note?: string;
  onCommit: (value: number) => void;
  onReset?: () => void;
}) {
  const inputId = useId();
  const noteId = useId();
  return (
    <FieldRow
      label={label}
      help={help}
      htmlFor={inputId}
      kind="input"
      disabled={disabled}
      title={title}
      divider={divider}
      noteId={noteId}
      note={note}
      onReset={onReset}
    >
      <NumberField
        id={inputId}
        label={label}
        value={value}
        several={several}
        min={min}
        max={max}
        step={step}
        bigStep={bigStep}
        suffix={suffix}
        disabled={disabled}
        normalize={normalize}
        minChars={minChars}
        describedBy={note === undefined ? undefined : noteId}
        inputRef={fieldRef}
        onCommit={onCommit}
      />
    </FieldRow>
  );
}

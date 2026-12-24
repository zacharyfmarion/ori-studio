import type { ReactNode } from 'react';
import { SegmentedControl } from '../SegmentedControl';
import { FieldRow } from './FieldRow';

export interface SegmentedRowOption {
  id: string;
  label: string;
  icon?: ReactNode;
  /** The app's tooltip over the option, rather than the native title (`SegmentedOption.tooltip`). */
  tooltip?: ReactNode;
  /** This option alone refuses a choice, its tooltip saying why (`SegmentedOption.disabled`). */
  disabled?: boolean;
}

/**
 * A segmented control in a row. Hugs its options rather than stretching — a
 * stretched two-option control reads as a half-filled progress bar. `value:
 * null` renders no active option: the mixed state.
 */
export function SegmentedRow({
  label,
  value,
  options,
  disabled,
  title,
  help,
  aside,
  divider,
  shortLabel,
  onChange,
  onReset,
}: {
  label: string;
  value: string | null;
  options: readonly SegmentedRowOption[];
  disabled?: boolean;
  title?: string;
  /** What the row means, behind a help mark beside its label: reachable by keyboard and touch, where a title is not. */
  help?: string;
  /** A mark of the caller's own beside the label (`FieldRow.aside`). */
  aside?: ReactNode;
  /** The rule under the row (`FieldRow.divider`). */
  divider?: boolean;
  /** Whether the options get the room a short label leaves (`FieldRow.shortLabel`). */
  shortLabel?: boolean;
  onChange: (value: string) => void;
  onReset?: () => void;
}) {
  return (
    <FieldRow
      label={label}
      kind="segmented"
      disabled={disabled}
      title={title}
      help={help}
      aside={aside}
      divider={divider}
      shortLabel={shortLabel}
      onReset={onReset}
    >
      <SegmentedControl
        size="sm"
        aria-label={label}
        options={options.map((option) => ({
          value: option.id,
          label: option.label,
          icon: option.icon,
          ...(option.tooltip !== undefined ? { tooltip: option.tooltip } : {}),
          ...(option.disabled ? { disabled: true } : {}),
        }))}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    </FieldRow>
  );
}

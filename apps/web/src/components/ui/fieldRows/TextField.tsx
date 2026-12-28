import { TextFieldBox, type TextFieldLook } from './TextFieldBox';
import { usePendingText } from './usePendingText';

/**
 * A text field in the panes' look, committed as it is typed
 * (`usePendingText`): on blur, after `idleMs` without typing, before any undo
 * or redo runs, before a save or any question about unsaved work, and when it
 * goes away — so nothing typed is ever lost. Each commit carries the session
 * it belongs to (one per focus), so a consumer that records history can make
 * one sitting at the field one entry.
 *
 * How many lines it takes:
 * - `one`, an input: Enter and Escape leave it, keeping what was typed;
 * - `wrap`, one line of text wrapped where it does not fit, as tall as its
 *   lines: Enter leaves it as Escape does, and a line break pasted in is a
 *   space;
 * - `many`, `rows` tall: Enter is a newline; Escape and Cmd/Ctrl+Enter leave.
 *
 * `bare`, it brings no look of its own: the text in its place's own size and
 * colour, for a field that stands where the text it edits was read. A `many`
 * one is then as tall as its lines, and its place shows the focus.
 *
 * There is nothing to revert to: the idle commits have already written most
 * of it, and undo is how a session is taken back. An input method's Enter and
 * Escape accept or cancel a conversion, and leave nothing. A read-only field
 * shows a value worked out for the author, to be read and never typed.
 */
export function TextField({
  value,
  readOnly = false,
  idleMs = 600,
  onCommit,
  ...look
}: TextFieldLook & {
  value: string;
  /** How long typing must pause before the draft commits. */
  idleMs?: number;
  /** Where what is typed goes; none for a read-only field. */
  onCommit?: (value: string, session: number) => void;
} & { [data: `data-${string}`]: string | undefined }) {
  const text = usePendingText({ value, idleMs, onCommit: onCommit ?? ignore });
  return (
    <TextFieldBox
      {...look}
      readOnly={readOnly}
      value={readOnly ? value : text.shown}
      onFocus={readOnly ? undefined : text.begin}
      onBlur={readOnly ? undefined : text.end}
      onChange={(next) => text.change(next)}
    />
  );
}

function ignore() {}

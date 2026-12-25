import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import styles from './NumberField.module.css';

/**
 * The numbers one field stands for, where several things each have one
 * (`NumberField.several`). The caller holds them; `step` is what the field
 * makes of a number a step on, within its own bounds.
 */
export interface SeveralNumbers {
  /** Whether a step moves any of them. */
  canStep: (step: (value: number) => number) => boolean;
  /** Each moved a step from where it is, as one change: only while they differ. */
  onStep: (step: (value: number) => number) => void;
}

/**
 * A number input that holds a draft and commits it on blur, flanked by − / +
 * step buttons. The three are one control: a frame with a line between each
 * button and the number, and the unit, if there is one, inside it after the
 * number.
 *
 * The draft is what keeps a half-typed number out of the engine: clearing the
 * field to type `16` would otherwise send an empty value and a grid resize per
 * keystroke. But it also made the native `type="number"` spinners lie — a click
 * on one moved the draft and nothing else, so the value did not change until the
 * field was blurred or took an Enter. The step buttons commit on the click, and
 * Arrow Up/Down is routed through them so the keyboard does the same thing.
 *
 * `steppers={false}` is for callers with no room for two more buttons — the grid
 * scale formula puts three fields and two operators on one line. Those still
 * lose the native spinners, and still commit on Arrow Up/Down.
 *
 * A `bigStep` is what a step moves by with Shift held, from the arrow keys or
 * the − / + buttons: an angle field stepping by degrees, and by 15° with Shift.
 * Without one, Shift steps as a plain step does.
 *
 * A `prefix` — an axis's letter, a size's glyph — sits inside the frame
 * before the number, and a drag across it scrubs the value, as Photoshop's
 * and Affinity's field labels do: a step per {@link SCRUB_PX} px, ten with
 * Shift. The field shows the value as it goes and commits once, on release,
 * so a scrub is one edit.
 *
 * With `several`, it stands for several numbers. While they agree, `value` is
 * the one they share and the field is as it is for one. While they differ,
 * `value` is null and the field reads "Mixed": a number typed is committed for
 * them all, and − and + move each by a step from its own (`several.onStep`).
 * It holds room for the word all along, so its buttons stay where they are as
 * the numbers come to agree.
 *
 * Its look is its own (`NumberField.module.css`): a screen that wants it
 * different asks through a prop, and places it through `className`, which lands
 * on the root (`docs/styling.md`). The input carries `data-number-field`, so a
 * screen's own rules for inputs can leave it alone.
 */
export function NumberField({
  id,
  label,
  value,
  several,
  min,
  max,
  step = 1,
  bigStep,
  suffix,
  prefix,
  steppers = true,
  disabled = false,
  normalize,
  variant,
  minChars = 2,
  className,
  describedBy,
  inputRef,
  onCommit,
}: {
  id?: string;
  /** Accessible name for the field, and the noun the step buttons are named after. */
  label: string;
  /**
   * Null while there is no number to show — a size not measured yet: the field is empty, and steps from `min` — or, with
   * `several`, while they differ.
   */
  value: number | null;
  /** The numbers it stands for, where it is several things' field. */
  several?: SeveralNumbers;
  min?: number;
  max?: number;
  step?: number;
  /** What a step moves by with Shift held, from the arrow keys or the − / + buttons; `step` when absent. */
  bigStep?: number;
  /** The unit, read-only inside the field after the number, and read after the value. */
  suffix?: string;
  /** Inside the frame, before the number — an axis's letter, a glyph — and the handle a drag scrubs the value by. Decorative: the field's `label` names it. */
  prefix?: ReactNode;
  steppers?: boolean;
  /** For a row whose subject is absent — no selection, nothing folded yet. */
  disabled?: boolean;
  /** Caller's own clamp — applied to typed and stepped values alike. */
  normalize?: (value: number) => number;
  /**
   * `card`: Settings ▸ Paper's pen cards, a measurement on a card: on the
   * settings well, the control scale's 28px, and the number centred in the
   * mono face.
   */
  variant?: 'card';
  /**
   * The fewest digits the number makes room for (2). A shorter number, or one
   * with a point or a sign in it, sits at the end of that room, and a longer
   * one widens the field. A caller whose values run longer passes their
   * length, so the field keeps one width.
   */
  minChars?: number;
  /** Placement only — a width, a margin, a grid cell. Lands on the root. */
  className?: string;
  /** The id of a line read with the field, as its row's note is, after its unit. */
  describedBy?: string;
  /** The input itself, for a caller that puts the focus in it. */
  inputRef?: Ref<HTMLInputElement>;
  onCommit: (value: number) => void;
}) {
  const { t } = useTranslation();
  const suffixId = useId();
  const [draft, setDraft] = useState(() => formatNumber(value));

  // Several numbers can still differ after one is typed for them all, each held to bounds of its own: `value` is null
  // before and after, so a commit asks for the field to be read again.
  const [commits, setCommits] = useState(0);
  useEffect(() => {
    setDraft(formatNumber(value));
  }, [value, commits]);

  const clamp = (next: number): number => {
    const normalized = normalize ? normalize(next) : next;
    if (min !== undefined && normalized < min) return min;
    if (max !== undefined && normalized > max) return max;
    return normalized;
  };

  // Step from what the field shows rather than from the committed value, so a
  // number typed but not yet blurred out of still steps from where it was left.
  const numberIn = (raw: string): number => {
    const parsed = Number(raw);
    return raw.trim() !== '' && Number.isFinite(parsed) ? parsed : (value ?? min ?? 0);
  };

  // Fractional steps accumulate float noise (0.1 + 0.2), and a settings field is
  // not the place to show it.
  const stepped = (from: number, direction: 1 | -1, big = false): number =>
    clamp(Number((from + direction * (big ? (bigStep ?? step) : step)).toFixed(6)));

  const shown = numberIn(draft);

  const commit = (next: number): void => {
    setDraft(formatNumber(next));
    // A no-op commit is not free: grid size round-trips through the engine and
    // the grid rows write an undo entry.
    if (next !== value) onCommit(next);
    if (several) setCommits((count) => count + 1);
  };

  // The numbers it stands for, while they differ and none is typed for them all: what "Mixed" says.
  const mixed = several && value === null && draft.trim() === '' ? several : null;

  const canStep = (direction: 1 | -1, big = false): boolean =>
    mixed
      ? mixed.canStep((from) => stepped(from, direction, big))
      : stepped(shown, direction, big) !== shown;
  const stepBy = (direction: 1 | -1, big: boolean): void => {
    if (!mixed) commit(stepped(shown, direction, big));
    else if (canStep(direction, big)) mixed.onStep((from) => stepped(from, direction, big));
  };

  const commitDraft = (): void => {
    const parsed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(formatNumber(value));
      return;
    }
    commit(clamp(parsed));
  };

  const stepButton = (direction: 1 | -1) => (
    <button
      type="button"
      className={styles.step}
      data-direction={direction === 1 ? 'up' : 'down'}
      // Out of the tab order on purpose: Arrow Up/Down on the field already does
      // this, and an options pane of these rows would otherwise carry two tab
      // stops per row. Still named, so voice control and a screen reader's
      // virtual cursor can reach them.
      tabIndex={-1}
      aria-label={
        direction === 1
          ? t('common:numberField.increase', 'Increase {{label}}', { label })
          : t('common:numberField.decrease', 'Decrease {{label}}', { label })
      }
      disabled={disabled || !canStep(direction)}
      // Keep focus in the field so stepping does not fire a blur commit of the
      // value that is already there.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => stepBy(direction, event.shiftKey)}
    >
      {direction === 1 ? (
        <Plus size={11} aria-hidden="true" />
      ) : (
        <Minus size={11} aria-hidden="true" />
      )}
    </button>
  );

  // A scrub of the prefix: where it started, and the number it started from.
  const scrub = useRef<{ pointerId: number; x: number; from: number; to?: number } | null>(null);
  const scrubHandlers = {
    onPointerDown(event: ReactPointerEvent<HTMLSpanElement>) {
      if (disabled || event.button !== 0) return;
      // Keep the focus where it is: the field commits on release, not on a blur.
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      scrub.current = { pointerId: event.pointerId, x: event.clientX, from: shown };
    },
    onPointerMove(event: ReactPointerEvent<HTMLSpanElement>) {
      const current = scrub.current;
      if (!current || current.pointerId !== event.pointerId) return;
      const steps = Math.trunc((event.clientX - current.x) / SCRUB_PX) * (event.shiftKey ? 10 : 1);
      current.to = clamp(Number((current.from + steps * step).toFixed(6)));
      setDraft(formatNumber(current.to));
    },
    onPointerUp(event: ReactPointerEvent<HTMLSpanElement>) {
      const current = scrub.current;
      if (!current || current.pointerId !== event.pointerId) return;
      scrub.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      if (current.to !== undefined) commit(current.to);
    },
    onPointerCancel() {
      scrub.current = null;
      setDraft(formatNumber(value));
    },
  };

  const bare = !steppers && !suffix && prefix === undefined && !several;
  const mixedWord = several ? t('common:fieldRow.mixed', 'Mixed') : undefined;

  const input = (
    <input
      ref={inputRef}
      id={id}
      className={
        bare
          ? ['control-row__input', styles.input, className].filter(Boolean).join(' ')
          : styles.input
      }
      data-number-field=""
      aria-label={label}
      aria-describedby={[suffix && suffixId, describedBy].filter(Boolean).join(' ') || undefined}
      type="number"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      placeholder={value === null ? mixedWord : undefined}
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commitDraft}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          // The native step would move the draft only, which is the confusion
          // the buttons exist to fix.
          event.preventDefault();
          stepBy(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey);
          return;
        }
        if (event.key === 'Enter') {
          event.currentTarget.blur();
          return;
        }
        if (event.key === 'Escape') {
          const field = event.currentTarget;
          // Land the revert before blurring, or the blur's commit still reads
          // the number Escape just discarded and writes it back.
          flushSync(() => setDraft(formatNumber(value)));
          field.blur();
        }
      }}
    />
  );

  if (bare) return input;

  return (
    <span
      className={[styles.field, className].filter(Boolean).join(' ')}
      data-variant={variant}
      data-disabled={disabled || undefined}
    >
      {steppers && stepButton(-1)}
      {prefix !== undefined && (
        <span className={styles.prefix} aria-hidden="true" data-number-scrub="" {...scrubHandlers}>
          {prefix}
        </span>
      )}
      {/* A label, so a click on the unit or beside the number lands in the
          input. No caller puts the field inside a label of its own: a click on
          a step button would reach the input through it. */}
      <label
        className={styles.value}
        data-several={several ? '' : undefined}
        data-mixed={mixed ? '' : undefined}
      >
        <span className={styles.number}>
          {/* Sets the number's width: see `.number` in the module. Digits,
              not the draft padded: a point or a sign is narrower than a digit,
              and 0.75 must take the room 1 does, or the field shifts. */}
          <span className={styles.sizer} aria-hidden="true">
            {draft.length > minChars ? draft : '0'.repeat(minChars)}
          </span>
          {input}
        </span>
        {suffix ? (
          <span id={suffixId} className={styles.suffix}>
            {suffix}
          </span>
        ) : null}
        {/* The word's room, held whether or not it shows. */}
        {several && (
          <span className={styles.word} aria-hidden="true">
            {mixedWord}
          </span>
        )}
      </label>
      {steppers && stepButton(1)}
    </span>
  );
}

/** How far a scrub of the prefix moves for one step. */
export const SCRUB_PX = 2;

function formatNumber(value: number | null): string {
  if (value === null) return '';
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

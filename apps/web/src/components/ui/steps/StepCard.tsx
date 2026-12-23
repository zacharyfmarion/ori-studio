import { forwardRef, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { isPrimaryModifier } from '../../../lib/platform';
import type { StepPress } from '../../../lib/steps/stepSelection';
import { Badge } from '../Badge';
import styles from './StepCard.module.css';

export interface StepCardProps {
  /** The entry's id, on the card as `data-step-id`: what a drop, a menu and a test find it by. */
  id: string;
  selected: boolean;
  /**
   * Several cards are selected, this one perhaps among them: a selected card
   * then shows no corner verbs, which act on one card alone.
   */
  several?: boolean;
  /** Whether this card is the grid's tab stop. */
  tabStop: boolean;
  /**
   * Its place among the grid's entries, 1-based, and how many there are: what
   * a screen reader says of an option while the grid mounts only the rows in
   * view. Absent, the listbox's mounted options are all there are.
   */
  position?: number;
  total?: number;
  /** Something dragged over the grid would land on this card. */
  dropTarget?: boolean;
  /** It is among the cards being dragged to move them: dimmed in place (`StepsGrid`'s `drag`). */
  dragged?: boolean;
  /** The card's accessible name, when it is not named by its parts (`labelledBy`). */
  label?: string;
  /** The ids of the parts the card is named by, in the order they are read. */
  labelledBy?: string;
  /** More of the card's own data attributes: what it is, for a test or a stylesheet of the surface's. */
  attributes?: Readonly<Record<`data-${string}`, string | undefined>>;
  /** The header's lead: a step's number, or a turn's name. */
  title: ReactNode;
  titleId?: string;
  /** Beside the title, at the header's end: the kind's badge (`StepCardBadge`), and what the surface puts by it. */
  kind: ReactNode;
  /** The well shows the paper it prints on, white in either theme, rather than the theme's ground. */
  paper: boolean;
  /** The well: a picture, a glyph, or a placeholder (`StepCardPlaceholder`). */
  children: ReactNode;
  /** Pointer shortcuts over the well's corner (`StepCardVerb`); absent where the sequence cannot change. */
  verbs?: ReactNode;
  /** Anything else over the well, after its verbs, placed by the surface: a link's state, a capture's progress. */
  overlay?: ReactNode;
  /** The instruction under the well. */
  instruction: ReactNode;
  instructionId?: string;
  /** The instruction is a stand-in for none, shown quieter. */
  instructionEmpty?: boolean;
  /**
   * Write the instruction on the card, from a double-click on it, which then
   * opens nothing; absent where it cannot be written.
   */
  onEditInstruction?: () => void;
  /** What a hover on an instruction that can be written says. */
  editInstructionHint?: string;
  /** The field the instruction is being written in, in its place (`StepCardInstructionEditor`); absent while it is only read. */
  instructionEditor?: ReactNode;
  /**
   * A press on the card, as the click completes, with its modifiers: Cmd
   * (Ctrl off Apple) to add or take away, Shift for a range.
   */
  onPress: (id: string, press: StepPress) => void;
  /** Open the entry in detail, from a double-click; absent for one with no detail. */
  onOpen?: (id: string) => void;
}

/**
 * One entry in a Steps grid (`StepsGrid`): a header with its number — or a
 * turn's name — and its kind, a square well holding its picture, and its
 * instruction under it. What goes in each is the surface's: a Diagram step's
 * picture and the ways to give it one, a turn's glyph (`TurnCard`).
 *
 * An `option` of the grid's listbox rather than a button: the grid is one
 * control, navigated with the arrows, and a screen reader announces it as a
 * list to choose from rather than a row of unrelated buttons. The grid moves
 * focus between cards as the selection moves (a roving tab stop), which is
 * what lets a screen reader follow it. The card is named from its parts, or by
 * a label of its own — never from the pointer shortcuts over its well, which
 * are hidden from assistive technology.
 *
 * A press reports its modifiers as the click completes, never as the button
 * goes down, so a press on a card of several selected keeps them all until it
 * lets go. Shift's press takes no text selection with it.
 */
export const StepCard = forwardRef<HTMLDivElement, StepCardProps>(function StepCard(
  {
    id,
    selected,
    several = false,
    tabStop,
    position,
    total,
    dropTarget = false,
    dragged = false,
    label,
    labelledBy,
    attributes,
    title,
    titleId,
    kind,
    paper,
    children,
    verbs,
    overlay,
    instruction,
    instructionId,
    instructionEmpty = false,
    onEditInstruction,
    editInstructionHint,
    instructionEditor,
    onPress,
    onOpen,
  },
  ref
) {
  // Selected among several, a card's verbs would act on it alone: they are not there.
  const shownVerbs = selected && several ? null : verbs;
  return (
    <div
      ref={ref}
      role="option"
      aria-posinset={position}
      aria-setsize={total}
      aria-selected={selected}
      aria-label={label}
      tabIndex={tabStop ? 0 : -1}
      aria-labelledby={labelledBy}
      className={styles.card}
      data-selected={selected || undefined}
      data-drop-target={dropTarget || undefined}
      data-dragged={dragged || undefined}
      data-step-id={id}
      {...attributes}
      // Shift extends the selection, not the page's text selection; the card
      // still takes focus, as any press gives it.
      onMouseDown={(event) => {
        if (!event.shiftKey) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
      }}
      onClick={(event) => onPress(id, { toggle: isPrimaryModifier(event), range: event.shiftKey })}
      onDoubleClick={onOpen && (() => onOpen(id))}
    >
      <div className={styles.header}>
        <span id={titleId} className={styles.number}>
          {title}
        </span>
        <span className={styles.kind}>{kind}</span>
      </div>
      <div className={styles.well} data-picture={paper || undefined}>
        {children}
        {shownVerbs ? <span className={styles.verbs}>{shownVerbs}</span> : null}
        {overlay}
      </div>
      {instructionEditor ?? (
        <div
          className={styles.caption}
          data-step-instruction=""
          data-editable={onEditInstruction ? '' : undefined}
          title={onEditInstruction && editInstructionHint}
          onDoubleClick={
            onEditInstruction &&
            ((event) => {
              event.stopPropagation();
              onEditInstruction();
            })
          }
        >
          <p
            id={instructionId}
            className={styles.instruction}
            data-empty={instructionEmpty || undefined}
          >
            {instruction}
          </p>
        </div>
      )}
    </div>
  );
});

/**
 * The field a card's instruction is written in, standing where it was read
 * (`StepCard`'s `instructionEditor`).
 *
 * Presses in it are the text's — placing the caret, selecting words, the
 * browser's own menu — never the card's: they select, open and drag nothing.
 * It is done when focus leaves it for anything but another window, and where
 * focus goes nowhere, as from Escape, the card takes it back, for the arrows
 * to walk on from.
 *
 * A pointer's shortcut, as the verbs over the well are: a listbox's options
 * hold no controls for assistive technology, and the surface's pane has the
 * field for it.
 */
export function StepCardInstructionEditor({
  onDone,
  children,
}: {
  onDone: () => void;
  /** A bare `TextField`. */
  children: ReactNode;
}) {
  const keep = (event: { stopPropagation: () => void }) => event.stopPropagation();
  return (
    <div
      className={styles.editor}
      data-step-instruction-editor=""
      onPointerDown={keep}
      onMouseDown={(event) => {
        event.stopPropagation();
        // The room round the text is the field's too: a press there keeps it.
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={keep}
      onDoubleClick={keep}
      onContextMenu={keep}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        // The window lost focus, not the field: it is still there to come back to.
        if (document.activeElement === event.target) return;
        const card = event.currentTarget.closest<HTMLElement>('[role="option"]');
        onDone();
        if (event.relatedTarget === null) card?.focus({ preventScroll: true });
      }}
    >
      {children}
    </div>
  );
}

/** The card's kind, a badge in its header: on one line, so whatever stands beside it gives way, not it. */
export function StepCardBadge({ id, children }: { id?: string; children: ReactNode }) {
  // Wrapped, so every card's header is one height, whatever its badge says.
  return (
    <span id={id} className={styles.kindBadge}>
      <Badge tone="neutral">{children}</Badge>
    </span>
  );
}

/** What the well says when it has no picture to show, and the ways to give it one. */
export function StepCardPlaceholder({ children }: { children: ReactNode }) {
  return <span className={styles.placeholder}>{children}</span>;
}

/**
 * A pointer's shortcut over the well's corner — Adjust pose, Annotate, Delete:
 * hidden from assistive technology and out of the tab order, the card's menu
 * and the surface's pane being the keyboard's way to the same verb. A press
 * takes no focus from the card's keys, and neither selects the card nor, as
 * part of a double-click, opens it.
 */
export function StepCardVerb({
  label,
  danger = false,
  onPress,
  children,
}: {
  label: string;
  /** It takes something away: it turns the danger colour under the pointer. */
  danger?: boolean;
  onPress: (event: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.verb}
      data-danger={danger ? '' : undefined}
      title={label}
      tabIndex={-1}
      aria-hidden="true"
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        onPress(event);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {children}
    </button>
  );
}

/** A card's Delete, over its well's corner: the card's menu, the surface's pane and the Delete key are the keyboard's. */
export function StepCardDeleteVerb({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <StepCardVerb
      label={label}
      danger
      onPress={(event) => {
        // The second click of a double-click lands on whatever card took this
        // one's place, which it must not delete too.
        if (event.detail > 1) return;
        onDelete();
      }}
    >
      <Trash2 size={14} />
    </StepCardVerb>
  );
}

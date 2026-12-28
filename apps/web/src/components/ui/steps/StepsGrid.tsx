import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { stepSlots, type StepSlot } from '../../../lib/steps/stepSlots';
import { StepDragPicture, type StepDragFace } from './StepDragPicture';
import { useStepsGridDrag, type StepsGridDragOptions } from './useStepsGridDrag';
import { useVirtualStepRows } from './useVirtualStepRows';
import styles from './StepsGrid.module.css';

/** What the grid hands each card: spread onto a `StepCard`, or a card built on one. */
export interface StepsGridCardProps {
  selected: boolean;
  /** Several cards are selected: a selected one shows no corner verbs (`StepCard`). */
  several: boolean;
  /** Whether this card is the grid's tab stop: the selected card, or the first while none is. */
  tabStop: boolean;
  /** Something dragged over the grid would land on this card. */
  dropTarget: boolean;
  /** It is among the cards being dragged: dimmed in place, while a line shows where they would land. */
  dragged: boolean;
  /** Its place among the entries, 1-based, and how many there are: the grid mounts only the rows in view. */
  position: number;
  total: number;
}

/** Where something dragged over the grid would land: on a card, or on the space between the cards. */
export type StepsGridDropTarget = { kind: 'card'; id: string } | { kind: 'grid' };

/** Cards dragged to move them, for a pointer (`useStepsGridDrag`), and the picture the drag carries. */
export interface StepsGridDrag<Step, Turn> extends StepsGridDragOptions {
  /** The pressed card's picture, drawn from its entry (`StepDragPicture`). */
  picture: (slot: StepSlot<Step, Turn>) => StepDragFace;
}

/**
 * Every entry of a sequence of steps, in order, as a grid of cards that is one
 * listbox: a Diagram's steps, a Fold sequence's.
 *
 * The selection is the surface's; this only shows it, and reports a press
 * between the cards (a press on a card is the card's, with its modifiers).
 * Where the surface selects several cards (`selectedIds`), the listbox is
 * multi-selectable and every one of them is selected alike; one of them is the
 * primary (`selectedId`), the caret the keys and the reveal follow. Focus
 * follows the primary — a roving tab stop
 * on its card — while focus is in the grid or nowhere at all, so a selection
 * made from a control elsewhere (a side pane, an Add step) never pulls focus
 * out of it, but deleting the focused card hands focus on to the card that
 * took its place rather than dropping it on the page. It scrolls a newly
 * selected primary into view, wherever the selection came from.
 *
 * Only the rows in view are mounted (`useVirtualStepRows`), so a sequence of
 * hundreds of steps scrolls as one of ten: the selected card's row stays
 * mounted wherever the grid is scrolled, so focus and the roving tab stop
 * always find it, and each card says where it is among them all
 * (`position`, `total`).
 *
 * The listbox itself takes focus (not Tab) from a press on the space between
 * cards, so a press there keeps focus in the grid and the next arrow's
 * selection carries it back onto a card. The arrows are the surface's
 * shortcuts, not the grid's: it moves nothing itself.
 *
 * A turn between two steps (D22) is a card of its own in its place (D24),
 * numbered none: the cards either side read 3 and 4 (`stepSlots`). What each
 * card is, the surface draws (`renderCard`, on `StepCard` or `TurnCard`).
 *
 * A surface whose sequence can change may add, for a pointer: an empty card's
 * outline after the last card that adds an entry at the end (`append`), and
 * the gap before every card — the first card's too — that adds one there, a
 * line and a "+" between the two cards on a hover (`insert`). A listbox holds only
 * its options, so both are hidden from assistive tech and never focused: the
 * surface's own Add and its card menu's Insert are the way there from the
 * keyboard. A press on either lands focus on the listbox, so the new entry's
 * card takes it.
 *
 * And it may let a pointer drag its cards to move them (`drag`): a press on a
 * selected card drags the selection, on any other that card alone. The cards
 * dragged dim in place, a line in a gap — before a card, or after a row's last
 * or the very last — shows where they would land, and the pointer carries a
 * picture of the card pressed (`useStepsGridDrag`). After the drop, focus is
 * on the selection's primary card, wherever it landed.
 */
export function StepsGrid<Step extends { id: string }, Turn extends { id: string }>({
  entries,
  isTurn,
  label,
  selectedId,
  selectedIds,
  onClear,
  renderCard,
  attributes,
  dropTarget = null,
  insert,
  append,
  drag,
}: {
  /** The sequence's order: its steps and the turns between them. */
  entries: readonly (Step | Turn)[];
  isTurn: (entry: Step | Turn) => entry is Turn;
  /** The listbox's accessible name. */
  label: string;
  /** The selected card, or the primary of several: where focus and the reveal go. */
  selectedId: string | null;
  /**
   * Every selected card, the primary among them, where the surface selects
   * several: the listbox is then multi-selectable. Absent, `selectedId` alone.
   */
  selectedIds?: readonly string[];
  /** A press between or below the cards: nothing selected. */
  onClear: () => void;
  /**
   * Each entry's card, from its slot: a step's with its number, a turn's with
   * the steps either side. A press on one goes to the card's own `onPress`.
   */
  renderCard: (slot: StepSlot<Step, Turn>, card: StepsGridCardProps) => ReactNode;
  /** More of the listbox's own data attributes: what the surface's shortcuts know it by. */
  attributes?: Readonly<Record<`data-${string}`, string>>;
  /** Where something dragged over the grid would land; null while nothing is. */
  dropTarget?: StepsGridDropTarget | null;
  /** An entry added in the gap before a card, for a pointer; absent where the sequence cannot change. */
  insert?: { label: string; onInsertBefore: (id: string) => void };
  /** An entry added at the end, from the tile after the last card; absent where the sequence cannot change. */
  append?: { label: string; onAppend: () => void };
  /** Cards dragged to move them; absent where the sequence cannot change, or a pointer may not move it. */
  drag?: StepsGridDrag<Step, Turn>;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const slotElements = useRef(new Map<string, HTMLDivElement>());
  const appends = append !== undefined;

  const rowIds = useMemo(
    () => [...entries.map((entry) => `entry:${entry.id}`), ...(appends ? ['append'] : [])],
    [entries, appends]
  );
  /** The selected card, to focus once its row mounts. */
  const pendingFocus = useRef<string | null>(null);
  const selectedIndex = entries.findIndex((entry) => entry.id === selectedId);
  // The tab stop's card stays mounted wherever the grid is scrolled.
  const { columns, margin, measured, virtualizer } = useVirtualStepRows(
    listRef,
    rowIds,
    Math.max(0, selectedIndex)
  );
  /** The selection last brought into view: only a new one is revealed. */
  const revealed = useRef<string | null>(null);

  useEffect(() => {
    // A grid that mounts onto a selection (Back from a step's detail, a view
    // switched back) runs this once before its columns are read, when the
    // selection's row is a guess: wait for the real one.
    if (!measured) return;
    // Deleting or inserting another entry, or a resize that changes the
    // columns, moves the selection's row without changing the selection: the
    // grid stays where the reader scrolled it.
    if (selectedId === revealed.current) return;
    pendingFocus.current = null;
    revealed.current = selectedId;
    if (selectedId === null) return;
    if (selectedIndex < 0) {
      // Not in this grid yet: reveal it once it is.
      revealed.current = null;
      return;
    }
    virtualizer.scrollToIndex(Math.floor(selectedIndex / columns), { align: 'auto' });
    // The grid places each card in a slot of its own; the card is the slot's option.
    const card =
      slotElements.current.get(selectedId)?.querySelector<HTMLElement>('[role="option"]') ?? null;
    const active = document.activeElement;
    const nowhere = active === null || active === document.body;
    if (!(nowhere || listRef.current?.contains(active))) return;
    if (!card) pendingFocus.current = selectedId;
    else if (active !== card) card.focus({ preventScroll: true });
  }, [measured, selectedId, selectedIndex, columns, virtualizer]);

  const tabStop = selectedId ?? entries[0]?.id ?? null;
  const slots = useMemo(() => stepSlots<Step, Turn>(entries, isTurn), [entries, isTurn]);
  const selectedSet = useMemo(
    () => new Set(selectedIds ?? (selectedId === null ? [] : [selectedId])),
    [selectedIds, selectedId]
  );
  const several = selectedSet.size > 1;
  const keep = useCallback((id: string, element: HTMLDivElement | null) => {
    if (!element) {
      slotElements.current.delete(id);
      return;
    }
    slotElements.current.set(id, element);
    if (pendingFocus.current !== id) return;
    // The selected card's row mounted after the selection reached it: it takes focus now.
    pendingFocus.current = null;
    const active = document.activeElement;
    if (active === document.body || listRef.current?.contains(active)) {
      element.querySelector<HTMLElement>('[role="option"]')?.focus({ preventScroll: true });
    }
  }, []);
  const rows = virtualizer.getVirtualItems();
  // A press between or below the cards drops the selection, as a press on empty canvas does elsewhere.
  const deselect = (event: { target: EventTarget; currentTarget: EventTarget }) => {
    if (event.target === event.currentTarget) onClear();
  };
  const order = useMemo(() => entries.map((entry) => entry.id), [entries]);
  const { dragging, gap, pictureRef, handlers } = useStepsGridDrag(
    drag && {
      ...drag,
      // The card a drag picks is under the pointer, which its press focused:
      // revealing it would scroll a row the view cuts off under the drag.
      onPick: (id) => {
        revealed.current = id;
        drag.onPick(id);
      },
    },
    {
      list: listRef,
      canvas: canvasRef,
      rows: { columns, margin, virtualizer },
      order,
      selected: selectedSet,
      // A moved card's row is mounted anew, which drops focus: the primary's card takes it back as it mounts.
      onDropped: () => {
        pendingFocus.current = selectedId;
      },
    }
  );
  const pressed = dragging && slots.find((slot) => slot.entry.id === dragging.pressed);

  return (
    <>
      <div
        ref={listRef}
        role="listbox"
        aria-label={label}
        aria-multiselectable={selectedIds !== undefined || undefined}
        // The listbox is the tab stop while the selected card's row is not mounted.
        tabIndex={
          rows.some((row) => row.index === Math.floor(Math.max(0, selectedIndex) / columns))
            ? -1
            : 0
        }
        className={styles.grid}
        {...attributes}
        data-drop-target={dropTarget?.kind === 'grid' || undefined}
        data-dragging={dragging !== null || undefined}
        onClick={deselect}
        {...handlers}
      >
        <div
          ref={canvasRef}
          className={styles.canvas}
          style={{ height: virtualizer.getTotalSize() }}
          onClick={deselect}
        >
          {rows.map((row) => (
            <div
              key={row.key}
              data-index={row.index}
              ref={virtualizer.measureElement}
              className={styles.row}
              style={{
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                transform: `translateY(${row.start - margin}px)`,
              }}
              onClick={deselect}
            >
              {slots.slice(row.index * columns, (row.index + 1) * columns).map((slot, column) => (
                // A slot, so the gap before the card is placed against it.
                <div
                  key={slot.entry.id}
                  ref={(element) => keep(slot.entry.id, element)}
                  className={styles.slot}
                  data-entry={slot.entry.id}
                >
                  {insert && (
                    <div
                      aria-hidden
                      className={styles.insert}
                      data-insert-before={slot.entry.id}
                      title={insert.label}
                      onClick={() => insert.onInsertBefore(slot.entry.id)}
                    >
                      <span className={styles.insertButton}>
                        <Plus size={13} aria-hidden />
                      </span>
                    </div>
                  )}
                  {gap?.id === slot.entry.id && (
                    // Where the cards dragged would land: the gap before this card, or after it.
                    <div aria-hidden className={styles.dropLine} data-drop-line={gap.side} />
                  )}
                  {renderCard(slot, {
                    selected: selectedSet.has(slot.entry.id),
                    several,
                    tabStop: slot.entry.id === tabStop,
                    dropTarget: dropTarget?.kind === 'card' && dropTarget.id === slot.entry.id,
                    dragged: dragging?.ids.has(slot.entry.id) ?? false,
                    position: row.index * columns + column + 1,
                    total: entries.length,
                  })}
                </div>
              ))}
              {append && row.index === Math.floor(slots.length / columns) && (
                // The place after the last card: the tile that adds an entry there.
                <div className={styles.slot} data-trailing="">
                  <div
                    aria-hidden
                    className={styles.addTile}
                    data-add-step-tile=""
                    // A double-click's second click, after a Delete moved this tile under the pointer, adds nothing.
                    onClick={(event) => {
                      if (event.detail <= 1) append.onAppend();
                    }}
                  >
                    <Plus size={18} aria-hidden />
                    {append.label}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {pressed && drag && (
        <StepDragPicture
          ref={pictureRef}
          face={drag.picture(pressed)}
          count={dragging?.ids.size ?? 1}
        />
      )}
    </>
  );
}

/**
 * Reorder a vertical list by dragging a row — long press on a finger, plain drag
 * on a mouse.
 *
 * # Why this is not a library
 *
 * The repo already had both halves. `DesignTabStrip` reorders a horizontal strip
 * by hit-testing the live DOM and permuting as it goes, and `useTouchLabel`
 * classifies a press-and-hold with a timer, a slop radius and a consumed click.
 * This composes them for a vertical list, which is the simplest possible case —
 * one container, no grid, no cross-list drag, no virtualization — and precisely
 * the case a drag library's weight buys nothing for.
 *
 * The one thing a library would have given free is keyboard reordering, and the
 * answer to that is the one `DesignTabStrip` already reached: a Move up / Move
 * down pair beside the drag, which is the accessible equivalent rather than a
 * convenience.
 *
 * When a press becomes a drag — a distance on a mouse, a hold on a finger —
 * and how the browser's scroll, context menu and closing click are kept out of
 * it is `usePressDrag`'s, which the Steps grid's drag (`useStepsGridDrag`)
 * starts from too.
 */
import { useCallback, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { POINTER_DRAG_THRESHOLD_PX, usePressDrag } from './usePressDrag';

export { POINTER_DRAG_THRESHOLD_PX };

export interface LongPressReorderOptions {
  /**
   * The attribute each row carries, holding its id — e.g. `data-cp-favorite`.
   * Rows are found through it rather than through refs, so the hit test reads
   * the same live DOM the user is looking at.
   */
  itemAttribute: string;
  /** Fired continuously during a drag, with the row's new index. */
  onReorder: (id: string, toIndex: number) => void;
  /** Fired once when a drag completes, with where it ended up. */
  onDragEnd?: (id: string, toIndex: number) => void;
}

export interface LongPressReorder {
  /** The row being dragged, for a `[data-dragging]` attribute. */
  draggingId: string | null;
  /**
   * Spread on every row. The row's id is read back from
   * {@link LongPressReorderOptions.itemAttribute}, so there is one handlers
   * object for the whole list rather than a closure per row.
   */
  handlers: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onContextMenu: (event: { preventDefault: () => void }) => void;
  };
  /**
   * True for the click that ends a drag, false otherwise.
   *
   * Callers must ask before running the row's own action. Without it, holding a
   * row to move it also activates it on release — the same trap `useTouchLabel`
   * documents, where holding Delete to find out what Delete does deletes.
   */
  consumeClick: () => boolean;
}

/** A row's press: which row, in which list, and the slot it was last reported in. */
interface RowPress {
  id: string;
  container: HTMLElement;
  lastIndex: number;
}

export function useLongPressReorder({
  itemAttribute,
  onReorder,
  onDragEnd,
}: LongPressReorderOptions): LongPressReorder {
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const press = usePressDrag<RowPress>({
    onArm: (row) => setDraggingId(row.id),
    onMove: (row, move) => {
      const next = dropIndex(row.container, itemAttribute, move.clientY);
      if (next === -1 || next === row.lastIndex) return;
      row.lastIndex = next;
      onReorder(row.id, next);
    },
    onEnd: (row) => {
      setDraggingId(null);
      onDragEnd?.(row.id, row.lastIndex);
    },
  });
  const { watch } = press;

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      const row = event.currentTarget;
      const id = row.getAttribute(itemAttribute);
      const container = row.parentElement;
      if (!id || !container) return;
      // A drag a second press interrupted is over.
      setDraggingId(null);
      watch(event, { id, container, lastIndex: rowIndex(container, itemAttribute, id) });
    },
    [itemAttribute, watch]
  );

  return {
    draggingId,
    handlers: { onPointerDown, onContextMenu: press.onContextMenu },
    consumeClick: press.consumeClick,
  };
}

function rows(container: HTMLElement, itemAttribute: string): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(`[${itemAttribute}]`)];
}

function rowIndex(container: HTMLElement, itemAttribute: string, id: string): number {
  return rows(container, itemAttribute).findIndex((row) => row.getAttribute(itemAttribute) === id);
}

/**
 * Which slot the pointer is over, or -1 when the list is empty.
 *
 * Read from the live DOM on every move rather than computed from the index the
 * row had at `pointerdown` — this reorders as it goes, so the dragged row's own
 * position changes mid-gesture and a remembered index would make every later
 * move look like a move. That is `DesignTabStrip`'s lesson, and it is the one
 * thing about this that is not obvious.
 *
 * Past either end the answer clamps rather than going blank. The favorites list
 * is short and the gap below its last row is the natural place to aim for when
 * you mean "put it last".
 */
function dropIndex(container: HTMLElement, itemAttribute: string, clientY: number): number {
  const list = rows(container, itemAttribute);
  if (list.length === 0) return -1;
  const over = list.findIndex((row) => {
    const box = row.getBoundingClientRect();
    return clientY >= box.top && clientY <= box.bottom;
  });
  if (over !== -1) return over;
  return clientY < list[0].getBoundingClientRect().top ? 0 : list.length - 1;
}

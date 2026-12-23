/**
 * Where cards dragged over a Steps grid would land
 * (`implementation-plans/diagram-batch-step-actions.md`, "Drag to reorder"):
 * the gap between two cards under the pointer, from the grid's geometry alone
 * — never from the cards on screen, which the grid mounts a few rows at a time
 * and can unmount under the pointer.
 *
 * The pointer's row comes from the grid's rows (its virtualizer's
 * measurements), its column from the width of a column and the gap between
 * them; the half of the card it is over picks the gap before or after that
 * card — the left or right half, or the top or bottom half where the grid is
 * one column. Past a row's last card, below the last row, or over the extra
 * step's card is the end. A gap where the cards would land exactly where they are
 * (inside the dragged block, or right beside it) is no target at all.
 *
 * Pure: no DOM, no store.
 */
import { gatherBefore } from './gatherOrder';

/** Before or after a card: the gap that card's edge faces. */
export type DropSide = 'before' | 'after';

/**
 * Where the line is drawn: the gap before a card — its insert gap — or after
 * one, which is the gap at the end of a row or after the last card.
 */
export interface DropGap {
  id: string;
  side: DropSide;
}

export interface StepsDropTarget {
  /** The entry the dragged ones land just before; null for the end. */
  beforeId: string | null;
  gap: DropGap;
}

/** A row of the grid, in the grid's own coordinates: its first entry is `index * columns`. */
export interface StepsGridRow {
  index: number;
  /** Its top, and its bottom — which is the top of the next: a row holds the gap below it. */
  start: number;
  end: number;
}

export interface StepsGridGeometry {
  columns: number;
  /** A column's width. */
  track: number;
  /** The space between two columns, and below each row. */
  gap: number;
  /** The row at a height: the last one that starts at or above it, the first above them all. */
  rowAt: (y: number) => StepsGridRow | undefined;
}

/**
 * The gap the cards `dragged` would drop into with the pointer at `point`, in
 * the grid's coordinates: `x` from the left of its first column, `y` from the
 * top of its first row. `order` is every entry, in order. Null where they
 * would land as they are, or over a grid with no entries.
 */
export function dropTargetAt(
  point: { x: number; y: number },
  geometry: StepsGridGeometry,
  order: readonly string[],
  dragged: ReadonlySet<string>
): StepsDropTarget | null {
  const last = order.length - 1;
  const row = geometry.rowAt(point.y);
  if (last < 0 || !row) return null;
  const { columns, track, gap } = geometry;
  const pitch = track + gap;
  // A gap between two columns goes half to each: the pointer is over the nearer card.
  const column = Math.min(columns - 1, Math.max(0, Math.floor((point.x + gap / 2) / pitch)));
  let index = row.index * columns + column;
  let side: DropSide;
  if (point.y >= row.end || index > last) {
    // Below the last row, or past a row's last card — the extra step's card, the empty columns: the end.
    index = last;
    side = 'after';
  } else if (columns === 1) {
    side = point.y < row.start + (row.end - row.start - gap) / 2 ? 'before' : 'after';
  } else {
    side = point.x < column * pitch + track / 2 ? 'before' : 'after';
  }
  const beforeId = side === 'before' ? order[index]! : (order[index + 1] ?? null);
  const landed = gatherBefore(order, (id) => id, dragged, beforeId);
  if (!landed || landed.every((id, at) => id === order[at])) return null;
  // After a card that a row's next card follows is that card's own gap: the line goes there.
  const rowEnd = index === last || index % columns === columns - 1;
  const gapAt: DropGap =
    side === 'after' && !rowEnd
      ? { id: order[index + 1]!, side: 'before' }
      : { id: order[index]!, side };
  return { beforeId, gap: gapAt };
}

/** Whether two gaps are the same place: one line, drawn once. */
export function sameDropGap(a: DropGap | null, b: DropGap | null): boolean {
  return a === b || (a !== null && b !== null && a.id === b.id && a.side === b.side);
}

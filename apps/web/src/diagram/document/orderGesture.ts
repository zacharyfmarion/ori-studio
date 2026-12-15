/**
 * What an edit of a diagram's order says it moved, for the page rules
 * (`pages/pageCounts.ts`, `retainPageCounts`) to keep page starts and counts
 * by. The two orders alone cannot always say: a block of K steps moved past M
 * steps, K greater than M, reads as the M having moved, and a step swapped
 * with the one beside it reads either way. So every order edit — one entry's
 * move (`moveStep`), several entries' move or nudge (`stepOrder.ts`) — notes
 * on the document it makes which entries it picked up, and the document it
 * made it from.
 */
import type { DiagramDocument } from './diagramDocument';

/** A run of entries a nudge moved one place, and the entry it moved past. */
export interface StepSwap {
  /** The run's ids, in order. */
  readonly run: readonly string[];
  /** The entry beside the run that it moved past, which now stands on its other side. */
  readonly past: string;
}

/**
 * What an order edit says it moved:
 *
 * - `moved`: these entries were picked up and put down elsewhere — a drag, a
 *   Position, a Move to, one entry's move — and every other entry kept its
 *   place;
 * - `nudged`: each run of the selection swapped places with the entry beside
 *   it, which way given by `direction` — Move Earlier or Later, a key — as one
 *   step's Move Earlier swaps it with its neighbour.
 */
export type StepOrderGesture =
  | { readonly kind: 'moved'; readonly ids: ReadonlySet<string> }
  | { readonly kind: 'nudged'; readonly direction: -1 | 1; readonly swaps: readonly StepSwap[] };

/** Each document an order edit made: the document it was made from, and what it moved. */
const noted = new WeakMap<
  DiagramDocument,
  { readonly from: DiagramDocument; readonly gesture: StepOrderGesture }
>();

/** `next`, made from `from` by an order edit that moved what `gesture` says, noted so. */
export function noteOrderGesture(
  from: DiagramDocument,
  next: DiagramDocument,
  gesture: StepOrderGesture
): DiagramDocument {
  noted.set(next, { from, gesture });
  return next;
}

/**
 * What the order edit that made `after` from `before` moved. Null where `after`
 * was not made from `before` by one order edit — any other edit, or several in
 * a row — whose two orders speak for themselves.
 */
export function orderGestureBetween(
  before: DiagramDocument,
  after: DiagramDocument
): StepOrderGesture | null {
  const note = noted.get(after);
  return note !== undefined && note.from === before ? note.gesture : null;
}

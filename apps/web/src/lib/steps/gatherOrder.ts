/**
 * Where several entries of a sequence land when they are moved together
 * (`implementation-plans/diagram-batch-step-actions.md`, D4): gathered into one
 * block, in the sequence's order, just before one entry. The Diagram's
 * `moveSteps` moves its document by this rule, and the Steps grid's drag reads
 * it to show no gap that would change nothing (`dropTarget.ts`), so the two
 * cannot disagree about what a drop does.
 *
 * Pure: no DOM, no store.
 */

/**
 * `items` with those `moving` names gathered, in their order, just before
 * item `beforeId` — at the end for null — and the rest keeping theirs: a split
 * selection lands as one block. Before a moving item is where that item
 * stands among the rest. Null when `beforeId` names no item.
 */
export function gatherBefore<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  moving: ReadonlySet<string>,
  beforeId: string | null
): T[] | null {
  const picked = items.filter((item) => moving.has(idOf(item)));
  const rest = items.filter((item) => !moving.has(idOf(item)));
  let at = rest.length;
  if (beforeId !== null) {
    const index = items.findIndex((item) => idOf(item) === beforeId);
    if (index < 0) return null;
    // The rest that stand before it: where it is among them, moving or not.
    at = items.slice(0, index).filter((item) => !moving.has(idOf(item))).length;
  }
  return [...rest.slice(0, at), ...picked, ...rest.slice(at)];
}

/**
 * Whether the entries `ids` names stand together in `order`, as one run: a
 * move of them gathers nothing. True for none or one.
 */
export function standTogether(order: readonly string[], ids: Iterable<string>): boolean {
  const wanted = new Set(ids);
  const first = order.findIndex((id) => wanted.has(id));
  if (first < 0) return true;
  let last = first;
  order.forEach((id, index) => {
    if (wanted.has(id)) last = index;
  });
  return order.slice(first, last + 1).every((id) => wanted.has(id));
}

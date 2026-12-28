/**
 * Several entries of an ordered list selected at once, by Finder's rules: a
 * Diagram's steps and turns (`implementation-plans/diagram-batch-step-actions.md`,
 * D1), and the marks on one step (`diagram-annotate-multi-select.md`, D1).
 * Pure, and by id: every rule is given the list's order — for the steps, the
 * steps and the turns between them, which are selected as steps are — and
 * answers a new selection.
 *
 * - A plain press selects that entry alone.
 * - A Cmd press (Ctrl off Apple) adds the entry, or takes it away.
 * - A Shift press selects every entry from the anchor to the one pressed;
 *   Cmd+Shift adds that range to what is selected.
 * - Shift+an arrow extends the selection one entry earlier or later.
 * - Select All selects every entry.
 *
 * Three things are kept: the entries selected, in the list's order; the
 * **primary**, the one the caret is on — the entry a pane shows, a detail
 * opens and the arrows walk from; and the **anchor**, where a Shift range
 * reaches from. Nothing selected has no primary; one selected is that one.
 *
 * The References and Fold browsers choose cards by other rules — a plain
 * press adds a card, and Shift does what the last press did
 * (`diagram/references/referencesBrowserSelection.ts`) — so they keep their own.
 */

export interface ListSelection {
  /** The selected entries' ids, in the list's order: empty, or holding {@link primary}. */
  readonly ids: readonly string[];
  /** The entry the caret is on: the one a pane shows and a detail opens; null when nothing is selected. */
  readonly primary: string | null;
  /** Where a Shift range reaches from: the last entry pressed without Shift; null before any. */
  readonly anchor: string | null;
}

/** The modifiers a press on an entry carries: Cmd (Ctrl off Apple) toggles, Shift ranges. */
export interface ListPress {
  readonly toggle: boolean;
  readonly range: boolean;
}

/** Which way Shift+an arrow extends the selection. */
export type ListSelectionDirection = 'earlier' | 'later';

/** Nothing selected. */
export const NO_LIST_SELECTION: ListSelection = Object.freeze({
  ids: Object.freeze([]) as readonly string[],
  primary: null,
  anchor: null,
});

/** One entry selected alone, its own anchor; nothing for null. */
export function singleListSelection(id: string | null): ListSelection {
  return id === null ? NO_LIST_SELECTION : { ids: [id], primary: id, anchor: id };
}

/** Whether two lists of ids are the same ids in the same order. */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a === b || (a.length === b.length && a.every((id, index) => id === b[index]));
}

/** Whether two selections are the same: their entries, their primary and their anchor. */
export function sameListSelection(a: ListSelection, b: ListSelection): boolean {
  return a.primary === b.primary && a.anchor === b.anchor && sameIds(a.ids, b.ids);
}

/** `ids` in the list's order, each once, those it does not hold left out. */
function inOrder(order: readonly string[], ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  return order.filter((id) => wanted.has(id));
}

/** Every entry from `from` to `to`, both included, in order. */
function between(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** Of `ids`, the entry nearest `id` in the list, the later of two as near; null for none. */
function nearestTo(order: readonly string[], ids: readonly string[], id: string): string | null {
  const at = order.indexOf(id);
  let nearest: string | null = null;
  let distance = Infinity;
  for (const candidate of inOrder(order, ids)) {
    const away = Math.abs(order.indexOf(candidate) - at);
    if (away <= distance) {
      nearest = candidate;
      distance = away;
    }
  }
  return nearest;
}

/**
 * A press on entry `id`, with its modifiers (D1, Finder's):
 *
 * - plain: `id` alone, the primary and the anchor;
 * - `toggle`: `id` added — the primary and the anchor — or taken away, the
 *   anchor still moving to it; the primary taken away, the entry still
 *   selected nearest it takes its place, so the caret stays where the press
 *   was rather than sending the grid off to the end of the selection;
 * - `range`: every entry from the anchor to `id`, the primary `id`, the anchor
 *   where it was; with `toggle` too, that range added to what is selected.
 *   With no anchor in the list, a range press is a plain one.
 *
 * The selection as it is for an id the list does not hold.
 */
export function pressListEntry(
  selection: ListSelection,
  order: readonly string[],
  id: string,
  { toggle, range }: ListPress
): ListSelection {
  if (!order.includes(id)) return selection;
  const { anchor } = selection;
  if (range && anchor !== null && order.includes(anchor)) {
    const reached = between(order, anchor, id);
    return {
      ids: toggle ? inOrder(order, [...selection.ids, ...reached]) : reached,
      primary: id,
      anchor,
    };
  }
  if (toggle) {
    if (selection.ids.includes(id)) {
      const ids = selection.ids.filter((selected) => selected !== id);
      const primary =
        selection.primary !== null && ids.includes(selection.primary)
          ? selection.primary
          : nearestTo(order, ids, id);
      return { ids, primary, anchor: id };
    }
    return { ids: inOrder(order, [...selection.ids, id]), primary: id, anchor: id };
  }
  return singleListSelection(id);
}

/**
 * Shift+an arrow: the caret moves one entry `direction` from the primary —
 * with nothing selected, from `from`, the entry the keys are on (a focused
 * card), as a plain arrow goes on from it; from neither, to the first entry
 * going later and the last going earlier; held at either end — and the
 * selection becomes every entry from the anchor to it. With no anchor in the
 * list, the entry it lands on alone.
 */
export function extendListSelection(
  selection: ListSelection,
  order: readonly string[],
  direction: ListSelectionDirection,
  from: string | null = null
): ListSelection {
  if (order.length === 0) return selection;
  const caret = selection.primary ?? from;
  const at = caret === null ? -1 : order.indexOf(caret);
  const step = direction === 'later' ? 1 : -1;
  const index =
    at < 0 ? (step > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, at + step));
  const id = order[index]!;
  const { anchor } = selection;
  if (anchor === null || !order.includes(anchor)) return singleListSelection(id);
  return { ids: between(order, anchor, id), primary: id, anchor };
}

/** Every entry: the primary kept where there is one, else the last; the anchor the first. */
export function selectAllEntries(
  selection: ListSelection,
  order: readonly string[]
): ListSelection {
  if (order.length === 0) return NO_LIST_SELECTION;
  const primary =
    selection.primary !== null && order.includes(selection.primary)
      ? selection.primary
      : order.at(-1)!;
  return { ids: [...order], primary, anchor: order[0]! };
}

/**
 * The entries `ids` names, selected together — a box drawn over them, copies
 * just pasted — in the list's order: the last of them the primary, and the
 * anchor `anchor` where it is one of them, else the last too. Nothing where
 * the list holds none.
 */
export function selectEntries(
  order: readonly string[],
  ids: Iterable<string>,
  anchor: string | null = null
): ListSelection {
  const selected = inOrder(order, ids);
  const primary = selected.at(-1);
  if (primary === undefined) return NO_LIST_SELECTION;
  return {
    ids: selected,
    primary,
    anchor: anchor !== null && selected.includes(anchor) ? anchor : primary,
  };
}

/**
 * The selection kept to the entries the list still holds, in its order now,
 * after an undo, a redo or anything else that took some away or moved them: a
 * primary that went gives its place to the last entry still selected, and an
 * anchor that went to the primary. The same selection when nothing went and
 * nothing moved.
 */
export function pruneListSelection(
  selection: ListSelection,
  order: readonly string[]
): ListSelection {
  const held = new Set(order);
  const ids = inOrder(order, selection.ids);
  const primaryHeld = selection.primary !== null && held.has(selection.primary);
  const anchorHeld = selection.anchor === null || held.has(selection.anchor);
  const kept =
    ids.length === selection.ids.length && ids.every((id, index) => id === selection.ids[index]);
  if (kept && primaryHeld === (selection.primary !== null) && anchorHeld) return selection;
  const primary = primaryHeld ? selection.primary : (ids.at(-1) ?? null);
  return {
    ids: primary === null ? [] : ids.includes(primary) ? ids : [primary],
    primary,
    anchor: anchorHeld ? selection.anchor : primary,
  };
}

/**
 * The selection as a store holds it — a primary and the set beside it — made
 * whole: the set when it holds the primary, the primary alone when it does
 * not (a selection set by its primary only), and nothing without a primary.
 */
export function listSelectionOf(
  primary: string | null,
  ids: readonly string[],
  anchor: string | null
): ListSelection {
  if (primary === null) return { ids: [], primary: null, anchor };
  return { ids: ids.includes(primary) ? ids : [primary], primary, anchor };
}

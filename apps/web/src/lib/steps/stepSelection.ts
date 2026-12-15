/**
 * Several entries of a sequence of steps selected at once, by Finder's rules
 * (`implementation-plans/diagram-batch-step-actions.md`, D1). Pure, and by id:
 * every rule is given the sequence's order — its steps and the turns between
 * them, which are selected as steps are — and answers a new selection.
 *
 * - A plain press selects that entry alone.
 * - A Cmd press (Ctrl off Apple) adds the entry, or takes it away.
 * - A Shift press selects every entry from the anchor to the one pressed;
 *   Cmd+Shift adds that range to what is selected.
 * - Shift+an arrow extends the selection one entry earlier or later.
 * - Select All selects every entry.
 *
 * Three things are kept: the entries selected, in the sequence's order; the
 * **primary**, the one the caret is on — the entry a pane shows, a detail
 * opens and the arrows walk from; and the **anchor**, where a Shift range
 * reaches from. Nothing selected has no primary; one selected is that one.
 *
 * The References and Fold browsers choose cards by other rules — a plain
 * press adds a card, and Shift does what the last press did
 * (`diagram/references/referencesBrowserSelection.ts`) — so they keep their own.
 */

export interface StepSelection {
  /** The selected entries' ids, in the sequence's order: empty, or holding {@link primary}. */
  readonly ids: readonly string[];
  /** The entry the caret is on: the one a pane shows and a detail opens; null when nothing is selected. */
  readonly primary: string | null;
  /** Where a Shift range reaches from: the last entry pressed without Shift; null before any. */
  readonly anchor: string | null;
}

/** The modifiers a press on an entry carries: Cmd (Ctrl off Apple) toggles, Shift ranges. */
export interface StepPress {
  readonly toggle: boolean;
  readonly range: boolean;
}

/** Which way Shift+an arrow extends the selection. */
export type StepSelectionDirection = 'earlier' | 'later';

/** Nothing selected. */
export const NO_STEP_SELECTION: StepSelection = Object.freeze({
  ids: Object.freeze([]) as readonly string[],
  primary: null,
  anchor: null,
});

/** One entry selected alone, its own anchor; nothing for null. */
export function singleStepSelection(id: string | null): StepSelection {
  return id === null ? NO_STEP_SELECTION : { ids: [id], primary: id, anchor: id };
}

/** `ids` in the sequence's order, each once, those it does not hold left out. */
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

/** Of `ids`, the entry nearest `id` in the sequence, the later of two as near; null for none. */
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
 *   With no anchor in the sequence, a range press is a plain one.
 *
 * The selection as it is for an id the sequence does not hold.
 */
export function pressStep(
  selection: StepSelection,
  order: readonly string[],
  id: string,
  { toggle, range }: StepPress
): StepSelection {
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
  return singleStepSelection(id);
}

/**
 * Shift+an arrow: the caret moves one entry `direction` from the primary —
 * with nothing selected, from `from`, the entry the keys are on (a focused
 * card), as a plain arrow goes on from it; from neither, to the first entry
 * going later and the last going earlier; held at either end — and the
 * selection becomes every entry from the anchor to it. With no anchor in the
 * sequence, the entry it lands on alone.
 */
export function extendStepSelection(
  selection: StepSelection,
  order: readonly string[],
  direction: StepSelectionDirection,
  from: string | null = null
): StepSelection {
  if (order.length === 0) return selection;
  const caret = selection.primary ?? from;
  const at = caret === null ? -1 : order.indexOf(caret);
  const step = direction === 'later' ? 1 : -1;
  const index =
    at < 0 ? (step > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, at + step));
  const id = order[index]!;
  const { anchor } = selection;
  if (anchor === null || !order.includes(anchor)) return singleStepSelection(id);
  return { ids: between(order, anchor, id), primary: id, anchor };
}

/** Every entry: the primary kept where there is one, else the last; the anchor the first. */
export function selectAllSteps(selection: StepSelection, order: readonly string[]): StepSelection {
  if (order.length === 0) return NO_STEP_SELECTION;
  const primary =
    selection.primary !== null && order.includes(selection.primary)
      ? selection.primary
      : order.at(-1)!;
  return { ids: [...order], primary, anchor: order[0]! };
}

/**
 * The selection kept to the entries the sequence still holds, in its order now,
 * after an undo, a redo or anything else that took some away or moved them: a
 * primary that went gives its place to the last entry still selected, and an
 * anchor that went to the primary. The same selection when nothing went and
 * nothing moved.
 */
export function pruneStepSelection(
  selection: StepSelection,
  order: readonly string[]
): StepSelection {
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
export function stepSelectionOf(
  primary: string | null,
  ids: readonly string[],
  anchor: string | null
): StepSelection {
  if (primary === null) return { ids: [], primary: null, anchor };
  return { ids: ids.includes(primary) ? ids : [primary], primary, anchor };
}

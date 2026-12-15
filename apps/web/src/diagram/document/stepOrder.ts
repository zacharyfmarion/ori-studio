/**
 * Several entries of a diagram's order — steps and the turns between them —
 * moved or duplicated at once (`implementation-plans/diagram-batch-step-actions.md`):
 * a drag of a selection, its Position, Move Earlier and Later, Duplicate.
 * Pure; each returns the very document it was given when nothing changes, so
 * the store records nothing for it.
 *
 * A move tells the page rules which entries it moved ({@link stepOrderGesture}),
 * for the store's `retainPageCounts` to keep page starts and counts by: the
 * order alone cannot always say (a block of K steps moved past M steps, K
 * greater than M, reads as the M having moved).
 */
import {
  copyStep,
  isLockedStep,
  isLockedTurn,
  isStep,
  isTurn,
  randomDiagramId,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramIdFactory,
} from './diagramDocument';

/** A run of entries a nudge moved one place, and the entry it moved past. */
export interface StepSwap {
  /** The run's ids, in order. */
  readonly run: readonly string[];
  /** The entry beside the run that it moved past, which now stands on its other side. */
  readonly past: string;
}

/**
 * What an order edit says it moved, read by the page rules (`retainPageCounts`):
 *
 * - `moved`: these entries were picked up and put down elsewhere — a drag, a
 *   Position, a Move to — and every other entry kept its place;
 * - `nudged`: each run of the selection swapped places with the entry beside
 *   it, which way given by `direction` — Move Earlier or Later, a key — as one
 *   step's Move Earlier swaps it with its neighbour.
 */
export type StepOrderGesture =
  | { readonly kind: 'moved'; readonly ids: ReadonlySet<string> }
  | { readonly kind: 'nudged'; readonly direction: -1 | 1; readonly swaps: readonly StepSwap[] };

/** The gesture each document an order edit made came from. */
const gestures = new WeakMap<DiagramDocument, StepOrderGesture>();

/** What the order edit that made `document` moved; null for any other document. */
export function stepOrderGesture(document: DiagramDocument): StepOrderGesture | null {
  return gestures.get(document) ?? null;
}

/** `document` with its entries in `entries`' order, noted as made by `gesture`. */
function reordered(
  document: DiagramDocument,
  entries: DiagramEntry[],
  gesture: StepOrderGesture
): DiagramDocument {
  const next = { ...document, steps: entries };
  gestures.set(next, gesture);
  return next;
}

function sameOrder(a: readonly DiagramEntry[], b: readonly DiagramEntry[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

/**
 * The entries `ids` names gathered, in the diagram's order, just before entry
 * `beforeId` — at the end for null — the rest keeping theirs (D4): a split
 * selection lands as one block. A newer build's entries move as any. Before a
 * selected entry is where that entry stands among the rest. The same document
 * when nothing moves, `ids` names no entry, or `beforeId` names none.
 */
export function moveSteps(
  document: DiagramDocument,
  ids: Iterable<string>,
  beforeId: string | null
): DiagramDocument {
  const moving = new Set(ids);
  const entries = document.steps;
  const picked = entries.filter((entry) => moving.has(entry.id));
  if (picked.length === 0) return document;
  const rest = entries.filter((entry) => !moving.has(entry.id));
  let at = rest.length;
  if (beforeId !== null) {
    const index = entries.findIndex((entry) => entry.id === beforeId);
    if (index < 0) return document;
    // The rest that stand before it: where it is among them, picked or not.
    at = entries.slice(0, index).filter((entry) => !moving.has(entry.id)).length;
  }
  const next = [...rest.slice(0, at), ...picked, ...rest.slice(at)];
  if (sameOrder(next, entries)) return document;
  return reordered(document, next, {
    kind: 'moved',
    ids: new Set(picked.map((entry) => entry.id)),
  });
}

/**
 * The entry a block of `ids` lands just before (null: the end) for its first
 * step to be number `number` (clamped), counted with the block taken out — the
 * Position field's: just before the step that will follow it, so a turn
 * before that step stays before it; as the last number, just after the last
 * step, as one step's `indexForStepNumber` places it.
 */
export function beforeIdForStepNumber(
  document: DiagramDocument,
  ids: Iterable<string>,
  number: number
): string | null {
  const moving = new Set(ids);
  const rest = document.steps.filter((entry) => !moving.has(entry.id));
  const others = rest.filter(isStep);
  const n = Math.min(Math.max(Math.round(number), 1), others.length + 1);
  if (n <= others.length) return others[n - 1]!.id;
  const last = others.at(-1);
  if (!last) return rest[0]?.id ?? null;
  return rest[rest.indexOf(last) + 1]?.id ?? null;
}

/** The block of `ids` moved so its first step is number `number` ({@link beforeIdForStepNumber}). */
export function moveStepsToNumber(
  document: DiagramDocument,
  ids: Iterable<string>,
  number: number
): DiagramDocument {
  const moving = [...ids];
  return moveSteps(document, moving, beforeIdForStepNumber(document, moving, number));
}

/** The runs of entries `ids` names, each a span of indices `[from, to]` in the diagram's order. */
function runsOf(entries: readonly DiagramEntry[], ids: ReadonlySet<string>): [number, number][] {
  const runs: [number, number][] = [];
  entries.forEach((entry, index) => {
    if (!ids.has(entry.id)) return;
    const last = runs.at(-1);
    if (last && last[1] === index - 1) last[1] = index;
    else runs.push([index, index]);
  });
  return runs;
}

/**
 * Whether a nudge of `ids` one place `direction` moves anything: one is
 * selected, and the first (earlier) or last (later) of the diagram's entries
 * is not.
 */
export function canNudgeSteps(
  document: DiagramDocument,
  ids: Iterable<string>,
  direction: -1 | 1
): boolean {
  const selected = new Set(ids);
  const entries = document.steps;
  const edge = direction < 0 ? entries[0] : entries.at(-1);
  return edge !== undefined && !selected.has(edge.id) && entries.some((e) => selected.has(e.id));
}

/**
 * Each run of the entries `ids` names moved one place `direction` — earlier,
 * or later — past the entry beside it, as one entry's Move Earlier and Later
 * moves it: a split selection stays split. The same document where the first
 * (earlier) or last (later) of the diagram's entries is selected, which has
 * nowhere to go, or `ids` names none ({@link canNudgeSteps}).
 */
export function nudgeSteps(
  document: DiagramDocument,
  ids: Iterable<string>,
  direction: -1 | 1
): DiagramDocument {
  const selected = new Set(ids);
  if (!canNudgeSteps(document, selected, direction)) return document;
  const entries = document.steps;
  const next = entries.slice();
  const swaps: StepSwap[] = [];
  for (const [from, to] of runsOf(entries, selected)) {
    const run = entries.slice(from, to + 1);
    if (direction < 0) {
      const past = entries[from - 1]!;
      next.splice(from - 1, run.length + 1, ...run, past);
      swaps.push({ run: run.map((entry) => entry.id), past: past.id });
    } else {
      const past = entries[to + 1]!;
      next.splice(from, run.length + 1, past, ...run);
      swaps.push({ run: run.map((entry) => entry.id), past: past.id });
    }
  }
  return reordered(document, next, { kind: 'nudged', direction, swaps });
}

/** Whether `duplicateSteps` copies the entries `ids` names: one is, and none is a newer build's. */
export function canDuplicateSteps(document: DiagramDocument, ids: Iterable<string>): boolean {
  const selected = new Set(ids);
  const picked = document.steps.filter((entry) => selected.has(entry.id));
  return (
    picked.length > 0 &&
    !picked.some((entry) => (isTurn(entry) ? isLockedTurn(entry) : isLockedStep(entry)))
  );
}

/**
 * A copy of every entry `ids` names, each run's copies just after that run, in
 * its order (D6): a turn is copied as a step is. A copied step starts no page
 * and keeps no frame offset (`copyStep`). The copies' ids, in order, beside
 * the document; null when nothing is copied: `ids` names no entry, or one is a
 * newer build's, whose raw form names its own id ({@link canDuplicateSteps}).
 */
export function duplicateSteps(
  document: DiagramDocument,
  ids: Iterable<string>,
  newId: DiagramIdFactory = randomDiagramId
): { document: DiagramDocument; copyIds: string[] } | null {
  const selected = new Set(ids);
  if (!canDuplicateSteps(document, selected)) return null;
  const entries = document.steps;
  const next: DiagramEntry[] = [];
  const copyIds: string[] = [];
  const runs = runsOf(entries, selected);
  let run = 0;
  entries.forEach((entry, index) => {
    next.push(entry);
    const span = runs[run];
    if (!span || index !== span[1]) return;
    for (const original of entries.slice(span[0], span[1] + 1)) {
      const copy = isTurn(original)
        ? { ...original, id: newId('turn') }
        : copyStep(original, newId);
      next.push(copy);
      copyIds.push(copy.id);
    }
    run += 1;
  });
  return { document: { ...document, steps: next }, copyIds };
}

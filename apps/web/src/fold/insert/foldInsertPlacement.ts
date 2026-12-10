/**
 * Where a step committed from the step on screen goes
 * (`implementation-plans/fold-insert-step.md`): after the path's tip; in
 * between the step on screen and the next step on the path (Insert); on a
 * branch of its own; or in place of the saved step a tool is rebuilding.
 *
 * The one answer to "what does a commit here do": the tool window's Insert |
 * New branch row, the strip's pending card, the Step pane's sentence and the
 * commit read it, so none of them guesses from the cursor alone.
 *
 * Pure: no React, no store.
 */
import type { FoldOp, FoldSequenceDocument } from '../document/foldSequenceDocument';
import {
  canInsertFoldOp,
  foldInsertTarget,
  type FoldInsertTarget,
} from '../document/foldSequenceEdits';
import { foldStepTree, parentKey } from '../document/foldStepTree';

/** The folder's choice where both are possible (plan D1: Insert by default, remembered for the session). */
export type FoldInsertChoice = 'insert' | 'branch';

/**
 * What a commit does: `append` at the path's tip, `branch` from a step that
 * is not the tip, `insert` before the next step on the path, or `replace` the
 * saved step a tool rebuilds in place.
 */
export type FoldCommitPlacement = 'append' | 'branch' | 'insert' | 'replace';

export interface FoldPlacement {
  placement: FoldCommitPlacement;
  /** The Insert | New branch row, showing the choice; null where the commit can go only one way. */
  row: { value: FoldInsertChoice } | null;
}

export interface FoldCommitPlacementInput {
  /** The op being committed — the kind control can turn a Precrease into a Valley — or null while there is none. */
  op: Pick<FoldOp, 'kind'> | null;
  /** The tool rebuilds a saved step in place: an Unfold's, a Repeat's. */
  rebuilding: boolean;
  readOnly: boolean;
  /** What a commit after the step on screen does with the next step on the path (`foldInsertTarget`). */
  target: FoldInsertTarget;
  /** The folder's choice, kept for the session (`FoldToolState.insertPlacement`). */
  chosen: FoldInsertChoice;
}

const APPEND: FoldInsertTarget = { status: 'append' };

/**
 * Where the commit goes, and whether the folder chooses it. In order: a
 * rebuild replaces its step; at the path's tip a step is appended; an op that
 * cannot go in part way (`canInsertFoldOp`), a read-only sequence, or a step
 * below that this build cannot record again (`locked`) can only branch — the
 * row offers only what works; anything else goes where the folder chose.
 */
export function foldCommitPlacement({
  op,
  rebuilding,
  readOnly,
  target,
  chosen,
}: FoldCommitPlacementInput): FoldPlacement {
  if (rebuilding) return { placement: 'replace', row: null };
  if (target.status === 'append') return { placement: 'append', row: null };
  if (!op || !canInsertFoldOp(op) || readOnly) return { placement: 'branch', row: null };
  if (target.status === 'locked') return { placement: 'branch', row: null };
  return { placement: chosen, row: { value: chosen } };
}

/**
 * The {@link FoldInsertTarget} of a commit after `after` — null for the flat
 * sheet — on a path given by its step ids from the first, as the session
 * holds it: each step on it is its parent's active child. With no document
 * (the blank square before the first edit) nothing follows the sheet.
 */
export function foldPathInsertTarget(
  document: FoldSequenceDocument | null,
  path: readonly string[],
  after: string | null
): FoldInsertTarget {
  if (!document) return APPEND;
  const tree = foldStepTree(document.steps);
  const activeChild: Record<string, string> = {};
  for (const id of path) {
    const node = tree.byId.get(id);
    if (node) activeChild[parentKey(node)] = id;
  }
  return foldInsertTarget(document, activeChild, after);
}

/**
 * The number a step committed at path entry `index` takes: one on from the
 * last numbered entry up to it (the sheet is 0; a turn has no number).
 * Appended, inserted or the first of a branch, a fold takes the same number;
 * an insert moves every later number on by one.
 */
export function foldNextStepNumber(
  entries: readonly { readonly number: number | null }[],
  index: number
): number {
  for (let at = index; at >= 0; at -= 1) {
    const number = entries[at]?.number;
    if (number !== null && number !== undefined) return number + 1;
  }
  return 1;
}

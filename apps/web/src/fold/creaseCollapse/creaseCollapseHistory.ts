/**
 * What Collapse holds between clicks, and its own Undo and Redo
 * (`implementation-plans/fold-collapse-new-creases.md`, "Pieces, picks and
 * new creases" and "Undo and Esc").
 *
 * Collapse holds the creases set (its picks), the new lines drawn, and a new
 * line's start while its end is placed. Each click or line that changes what
 * it holds is one edit, and so is Esc letting go of all of it: Undo brings
 * back what it held before, Redo makes the edit again. While it holds
 * anything, or has an edit to step through, Undo and Redo are its own and
 * never reach the document: the document's would change the step the work
 * was done on, and drop it — a crease clicked off by mistake included. Once
 * it holds nothing and has nothing left to undo, Undo is the document's
 * again. None of it is saved.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import type { ToolHistoryAnswer, ToolHistoryVerb } from '../../workspaces/toolHistory';
import type { FoldPaneId } from '../canvas/foldPicking';
import type { FoldCollapsePick } from './creaseCollapsePicks';
import type { FoldCollapseNewLine } from './creaseCollapseStretches';

/** What a click does: set a crease the paper has, or draw a new one. */
export type FoldCollapseMode = 'existing' | 'new';

/** Where a new line starts: on the pane clicked, in that pane's frame (the folded pane's scene, or the sheet). */
export interface FoldCollapseStart {
  pane: FoldPaneId;
  at: Point;
}

/**
 * How this Collapse's edits were made, as `fold step added` reports it
 * (`analytics/trackFold.ts`): Crease through all layers on for any click or
 * line, and the panes lines were drawn on.
 */
export interface FoldCollapseUse {
  throughAll: boolean;
  folded: boolean;
  creasePattern: boolean;
}

export const FOLD_COLLAPSE_UNUSED: FoldCollapseUse = {
  throughAll: false,
  folded: false,
  creasePattern: false,
};

/** What Collapse holds after an edit: what Undo brings back, and Redo makes again. */
export interface FoldCollapseEdit {
  picks: readonly FoldCollapsePick[];
  lines: readonly FoldCollapseNewLine[];
  use: FoldCollapseUse;
}

/** Collapse's own history: what Undo brings back, the latest last, and what Redo makes again. */
export interface FoldCollapseHistory {
  undo: readonly FoldCollapseEdit[];
  redo: readonly FoldCollapseEdit[];
}

export const FOLD_COLLAPSE_NO_HISTORY: FoldCollapseHistory = { undo: [], redo: [] };

/** The history once an edit is made from `before`: Undo brings `before` back, and Redo has nothing left. */
export function collapseEdited(
  history: FoldCollapseHistory,
  before: FoldCollapseEdit
): FoldCollapseHistory {
  return { undo: [...history.undo, before], redo: [] };
}

/** Undo's step from `now`: what it brings back, and the history after. Null with nothing to undo. */
export function collapseUndone(
  history: FoldCollapseHistory,
  now: FoldCollapseEdit
): { edit: FoldCollapseEdit; history: FoldCollapseHistory } | null {
  const edit = history.undo.at(-1);
  if (!edit) return null;
  return { edit, history: { undo: history.undo.slice(0, -1), redo: [...history.redo, now] } };
}

/** Redo's step from `now`: the edit it makes again, and the history after. Null with nothing to redo. */
export function collapseRedone(
  history: FoldCollapseHistory,
  now: FoldCollapseEdit
): { edit: FoldCollapseEdit; history: FoldCollapseHistory } | null {
  const edit = history.redo.at(-1);
  if (!edit) return null;
  return { edit, history: { undo: [...history.undo, now], redo: history.redo.slice(0, -1) } };
}

/** What Collapse's history is read from: the tools' state, or any part of it with these. */
export interface FoldCollapseHolding {
  tool: string;
  collapseStart: FoldCollapseStart | null;
  collapsePicks: readonly unknown[];
  collapseLines: readonly unknown[];
  collapseHistory: FoldCollapseHistory;
}

/** Whether Collapse holds work the document's history would drop: a start, a crease set or a line. */
export function collapseHolds(state: FoldCollapseHolding): boolean {
  return (
    state.collapseStart !== null || state.collapsePicks.length > 0 || state.collapseLines.length > 0
  );
}

/**
 * How Collapse answers Undo or Redo (`workspaces/toolHistory.ts`): `run`, a
 * step of its own — Undo lets go of a placed start first; `hold`, nothing of
 * its own to step but work the document's would drop, so neither runs;
 * `pass`, the document's, while Collapse holds nothing and has no edit to
 * step through, or is not in hand.
 */
export function collapseHistoryAnswer(
  state: FoldCollapseHolding,
  verb: ToolHistoryVerb
): ToolHistoryAnswer {
  if (state.tool !== 'collapse') return 'pass';
  const { undo, redo } = state.collapseHistory;
  if (verb === 'undo') {
    if (state.collapseStart !== null || undo.length > 0) return 'run';
    return collapseHolds(state) ? 'hold' : 'pass';
  }
  if (redo.length > 0) return 'run';
  return collapseHolds(state) || undo.length > 0 ? 'hold' : 'pass';
}

/** The panes this Collapse's lines were drawn on, as `fold step added`'s `drawn_on` names them. */
export function collapseDrawnOn(
  use: FoldCollapseUse
): 'none' | 'folded' | 'crease_pattern' | 'both' {
  if (use.folded && use.creasePattern) return 'both';
  if (use.folded) return 'folded';
  return use.creasePattern ? 'crease_pattern' : 'none';
}

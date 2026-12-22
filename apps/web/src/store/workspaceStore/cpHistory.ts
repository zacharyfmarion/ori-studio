import { releaseFoldedFigureHandles } from '../../cp-workspace/folded/foldedFigureHandles';
import {
  foldedFiguresAtRest,
  foldedSelectionAtRest,
} from '../../cp-workspace/folded/foldedFiguresAtRest';
import { MAX_CP_HISTORY } from '../../cp-editor/cpCommandRules';
import { withCpUndoEntry, type CpUndoEntry } from '../../cp-editor/cpUndo';
import type { OristudioCpHistoryEntry, WorkspaceState } from './types';

export { MAX_CP_HISTORY };

/** What is on Edit's canvas beside the crease pattern, and goes into every undo entry. */
type CpCanvasContents = Pick<
  WorkspaceState,
  | 'oristudioCpAnnotations'
  | 'oristudioCpFoldedFigures'
  | 'oristudioCpActiveFoldedFigureId'
  | 'oristudioCpInlineSimulations'
  | 'oristudioCpHeldSpots'
>;

/**
 * `undo` as Edit keeps it, with what else was on the canvas. The entry does not
 * take a reference to its figures' wasm handles: whether it needs one of its own
 * depends on whether the live figures stay live, which the caller knows
 * (`foldedFigureHandles.ts`).
 */
export function cpHistoryEntry(
  undo: CpUndoEntry,
  canvas: CpCanvasContents
): OristudioCpHistoryEntry {
  const figures = canvas.oristudioCpFoldedFigures;
  return {
    ...undo,
    annotations: canvas.oristudioCpAnnotations,
    // Never a figure mid-press: undo would put back one that waits on a fold for
    // ever (`foldedFiguresAtRest.ts`).
    foldedFigures: foldedFiguresAtRest(figures),
    activeFoldedFigureId: foldedSelectionAtRest(canvas.oristudioCpActiveFoldedFigureId, figures),
    inlineSimulations: canvas.oristudioCpInlineSimulations,
    heldSpots: canvas.oristudioCpHeldSpots,
  };
}

/**
 * Edit's undo stack with `entry` on top ({@link withCpUndoEntry}). Every push
 * goes through here: an entry the cap drops lets go of the folded-figure handles
 * it was keeping alive.
 */
export function withCpHistoryEntry(
  past: readonly OristudioCpHistoryEntry[],
  entry: OristudioCpHistoryEntry
): OristudioCpHistoryEntry[] {
  return withCpUndoEntry(past, entry, (dropped) =>
    releaseFoldedFigureHandles(dropped.foldedFigures ?? [])
  );
}

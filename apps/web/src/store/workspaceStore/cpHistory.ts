import { releaseFoldedFigureHandles } from '../../cp-workspace/folded/foldedFigureHandles';
import {
  foldedFiguresAtRest,
  foldedSelectionAtRest,
} from '../../cp-workspace/folded/foldedFiguresAtRest';
import type {
  OristudioCpCommandResult,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import {
  restoreOristudioCpDocumentInPlace,
  restoreOristudioCpGeometryInPlace,
} from './oristudioCpRuntime';
import { MAX_CP_HISTORY } from '../../cp-editor/cpCommandRules';
import { withCpUndoEntry, type CpUndoDocument, type CpUndoEntry } from '../../cp-editor/cpUndo';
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

/**
 * What an undo entry keeps of `state` to put it back: its compact geometry,
 * the same arrays the store holds, not a copy (see {@link CpUndoDocument}).
 */
export function cpHistoryDocumentOf(state: OristudioCpDocumentState): CpUndoDocument {
  return state.geometry ? { geometry: state.geometry } : { snapshot: state.document };
}

/** Put the crease pattern an undo entry holds back into the kernel, in place. */
export function restoreCpHistoryDocument(
  document: CpUndoDocument,
  source: OristudioCpDocumentState['source'],
  lastCommandResult: OristudioCpCommandResult | null = null
): Promise<OristudioCpDocumentState> {
  return 'geometry' in document
    ? restoreOristudioCpGeometryInPlace(document.geometry, source, lastCommandResult)
    : restoreOristudioCpDocumentInPlace(document.snapshot, source, lastCommandResult);
}

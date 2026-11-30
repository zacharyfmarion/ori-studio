/**
 * Whether a step of the sequence is 3D, for what gates on it rather than
 * draws it (`implementation-plans/fold-3d-folds.md`, D6, "Downstream"): the
 * rail's and `selectTool`'s tools that need flat paper, Repeat's range, Send
 * to Edit and the FOLD export.
 *
 * The same predicate the pane asks ({@link foldShowsPlaced}): a landed step's
 * summary says, and a step still landing is 3D while its path holds an angled
 * op. A broken or locked step is not 3D.
 *
 * Pure: no React, no store.
 */
import { foldStepTree, pathTo } from '../../document/foldStepTree';
import type { FoldStepNode } from '../../document/foldSequenceDocument';
import { isPlacedFoldState } from '../../engine/foldEngineWire';
import { selectFoldCursorNode, type FoldSessionNode, type FoldSessionSnapshot } from '../../session/foldSessionState';
import { foldPathHoldsAngle, foldShowsPlaced, isAngledFoldOp } from './foldShownPlaced';

/** A step's replay is under way, so its path decides until it lands. */
function landing(node: FoldSessionNode): boolean {
  return node.status !== 'broken' && node.status !== 'locked';
}

/**
 * Whether a step is 3D, by its replay; `holdsAngle` (its path holds an angled
 * op) is asked only while it has no summary.
 */
export function foldNodePlaced(node: FoldSessionNode, holdsAngle: () => boolean): boolean {
  return foldShowsPlaced(node.summary, { holdsAngle: node.summary ? false : holdsAngle(), landing: landing(node) });
}

/** Whether the step on screen is 3D. The sheet is flat. */
export function foldCursorPlaced(snapshot: Pick<FoldSessionSnapshot, 'sequence' | 'cursor' | 'nodes' | 'sheet'>): boolean {
  const { cursor, sequence } = snapshot;
  if (cursor === null) return false;
  return foldNodePlaced(selectFoldCursorNode(snapshot as FoldSessionSnapshot), () =>
    sequence ? foldPathHoldsAngle(pathTo(foldStepTree(sequence.steps), cursor)) : false
  );
}

/**
 * Whether the step on screen has landed 3D, by its summary alone: what puts a
 * tool that needs flat paper down. A step still landing counts as 3D while
 * its path holds an angled op ({@link foldCursorPlaced}), but it may yet land
 * flat, as a fold back to flat from a 3D state does, so it does not count here
 * until it has landed.
 */
export function foldCursorLandedPlaced(snapshot: Pick<FoldSessionSnapshot, 'cursor' | 'nodes' | 'sheet'>): boolean {
  if (snapshot.cursor === null) return false;
  const { summary } = selectFoldCursorNode(snapshot as FoldSessionSnapshot);
  return summary !== null && isPlacedFoldState(summary);
}

/** A path's steps, the sheet first: each with its document node (null for the sheet) and its replay. */
export interface FoldPlacedPathEntry {
  readonly node: FoldStepNode | null;
  readonly session: FoldSessionNode;
}

/** Whether each entry of a path, the sheet first, is 3D. */
export function foldPathPlaced(entries: readonly FoldPlacedPathEntry[]): boolean[] {
  let holds = false;
  return entries.map(({ node, session }) => {
    if (node?.op !== undefined && isAngledFoldOp(node.op)) holds = true;
    const held = holds;
    return foldNodePlaced(session, () => held);
  });
}

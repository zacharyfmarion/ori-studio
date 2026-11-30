/**
 * Whether the folded pane is 3D (`implementation-plans/fold-3d-folds.md`,
 * "The pane turns 3D", "When"): exactly while the state it shows is 3D.
 *
 * One question, one predicate: {@link isPlacedFoldState} on the state's
 * summary, which every consumer asks through {@link foldShowsPlaced}. Two
 * rules ride on it, and live here so no consumer writes its own:
 *
 * - a state that is still landing has no summary, so its step's path decides:
 *   one holding an angled op counts as 3D, and a file never flashes flat while
 *   it replays. A step that can have no state at all (broken, locked) is not
 *   landing, and is not 3D: the pane shows no picture for it;
 * - once a tool's preview has gone 3D it stays 3D until the tool commits or
 *   is cancelled ({@link foldPlacedLatch}), so a preview going back and forth
 *   past flat does not flip the camera. Only a preview going 3D sets it: the
 *   step on screen being 3D while a preview is on its way does not.
 *
 * Pure: no React, no store.
 */
import type { FoldOp, FoldStepNode } from '../../document/foldSequenceDocument';
import { isPlacedFoldState, type FoldStateSummary } from '../../engine/foldEngineWire';

/**
 * A valley or mountain that leaves paper standing: an angle short of flat.
 * 180 folds it flat; 0 turns nothing, or opens a crease flat.
 */
export function isAngledFoldOp(op: FoldOp): boolean {
  return (op.kind === 'valley' || op.kind === 'mountain') && op.angle !== undefined && op.angle > 0 && op.angle < 180;
}

/** Whether a step's path, the first step first, holds an angled op; a locked step holds none it can read. */
export function foldPathHoldsAngle(path: readonly FoldStepNode[] | null): boolean {
  return path?.some((step) => step.op !== undefined && isAngledFoldOp(step.op)) ?? false;
}

/**
 * Whether the state shown is 3D: its summary's answer once it has one; until
 * then, while it is landing, its path's (`foldPathHoldsAngle`). A step that is
 * not landing and has no summary (broken, locked) is not 3D. The sheet is flat.
 */
export function foldShowsPlaced(
  summary: Pick<FoldStateSummary, 'spatial'> | null,
  path: { holdsAngle: boolean; landing: boolean }
): boolean {
  return summary ? isPlacedFoldState(summary) : path.landing && path.holdsAngle;
}

/** What the latch holds: whether a preview went 3D, and for which tool session. */
export interface FoldPlacedLatch {
  /** The preview in flight it latched for; null for none. */
  session: string | null;
}

export const FOLD_PLACED_UNLATCHED: FoldPlacedLatch = { session: null };

/**
 * The latch's next state, and whether it holds the pane 3D (`held`): a
 * preview of the session in flight that landed 3D (`previewPlaced`) sets it,
 * and it holds for as long as that session is the one in flight; the tool
 * committing or cancelling (`previewing` null, or another session) lets it
 * go. The pane is 3D when the state shown is, or the latch holds.
 */
export function foldPlacedLatch(
  latch: FoldPlacedLatch,
  previewPlaced: boolean,
  previewing: string | null
): { latch: FoldPlacedLatch; held: boolean } {
  if (previewing === null) return { latch: FOLD_PLACED_UNLATCHED, held: false };
  if (previewPlaced) return { latch: latch.session === previewing ? latch : { session: previewing }, held: true };
  const held = latch.session === previewing;
  return { latch: held ? latch : FOLD_PLACED_UNLATCHED, held };
}

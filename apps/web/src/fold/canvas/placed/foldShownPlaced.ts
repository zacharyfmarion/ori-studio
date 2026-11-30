/**
 * Whether the folded pane is 3D (`implementation-plans/fold-3d-folds.md`,
 * "The pane turns 3D", "When"): exactly while the state it shows is 3D.
 *
 * One question, one predicate: {@link isPlacedFoldState} on the state's
 * summary, which every consumer asks through {@link foldShowsPlaced}. Two
 * rules ride on it, and live here so no consumer writes its own:
 *
 * - a state that has not landed yet has no summary, so its step's path
 *   decides: one holding an angled op counts as 3D, and a file never flashes
 *   flat while it replays;
 * - once a tool's preview has gone 3D it stays 3D until the tool commits or
 *   is cancelled ({@link foldPlacedLatch}), so a preview going back and forth
 *   past flat does not flip the camera.
 *
 * Pure: no React, no store.
 */
import type { FoldOp, FoldStepNode } from '../../document/foldSequenceDocument';
import { isPlacedFoldState, type FoldStateSummary } from '../../engine/foldEngineWire';

/** A valley or mountain short of flat: a step that leaves paper standing. */
export function isAngledFoldOp(op: FoldOp): boolean {
  return (op.kind === 'valley' || op.kind === 'mountain') && op.angle !== undefined && op.angle !== 180;
}

/** Whether a step's path, the first step first, holds an angled op; a locked step holds none it can read. */
export function foldPathHoldsAngle(path: readonly FoldStepNode[] | null): boolean {
  return path?.some((step) => step.op !== undefined && isAngledFoldOp(step.op)) ?? false;
}

/**
 * Whether the state shown is 3D: its summary's answer once it has one, and
 * until then its path's (`foldPathHoldsAngle`). The sheet is flat.
 */
export function foldShowsPlaced(summary: Pick<FoldStateSummary, 'spatial'> | null, pathHoldsAngle: boolean): boolean {
  return summary ? isPlacedFoldState(summary) : pathHoldsAngle;
}

/** What the latch holds: whether a preview went 3D, and for which tool session. */
export interface FoldPlacedLatch {
  /** The preview in flight it latched for; null for none. */
  session: string | null;
}

export const FOLD_PLACED_UNLATCHED: FoldPlacedLatch = { session: null };

/**
 * The latch's next state and the answer it gives (`placed`): a preview that
 * went 3D (`shownPlaced` while `previewing` names its session) keeps the pane
 * 3D for as long as that session is the one in flight; the tool committing
 * or cancelling (`previewing` null, or another session) lets it go.
 */
export function foldPlacedLatch(
  latch: FoldPlacedLatch,
  shownPlaced: boolean,
  previewing: string | null
): { latch: FoldPlacedLatch; placed: boolean } {
  if (previewing === null) return { latch: FOLD_PLACED_UNLATCHED, placed: shownPlaced };
  const held = latch.session === previewing;
  if (shownPlaced) return { latch: held ? latch : { session: previewing }, placed: true };
  return { latch: held ? latch : FOLD_PLACED_UNLATCHED, placed: held };
}

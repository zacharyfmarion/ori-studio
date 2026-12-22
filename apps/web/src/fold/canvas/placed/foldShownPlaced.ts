/**
 * Whether the folded pane is 3D (`implementation-plans/fold-3d-folds.md`,
 * "The pane turns 3D", "When"): exactly while the state it shows is 3D.
 *
 * One question, one predicate: {@link isPlacedFoldState} on the state's
 * summary, which every consumer asks through {@link foldShowsPlaced}. A state
 * that is still landing has no summary, so its step's path decides: one
 * holding an angled op counts as 3D, and a file never flashes flat while it
 * replays. A step that can have no state at all (broken, locked) is not
 * landing, and is not 3D: the pane shows no picture for it.
 *
 * Nothing holds the pane 3D past what it shows: a preview that turns flat —
 * a fold on flat paper set to 180°, a bend unfolded to 0°, a sequence tool's
 * flat target — shows flat, and the pane goes back to 2D until a preview
 * turns 3D again.
 *
 * Pure: no React, no store.
 */
import type { FoldOp, FoldStepNode } from '../../document/foldSequenceDocument';
import { isPlacedFoldState, type FoldStateSummary } from '../../engine/foldEngineWire';

/**
 * Whether a valley's or mountain's angle leaves paper standing: short of flat
 * either way. 180 folds it flat; 0 turns nothing, or opens a crease flat.
 */
export function isAngleShortOfFlat(angle: number): boolean {
  return angle > 0 && angle < 180;
}

/** A valley or mountain that leaves paper standing: an angle short of flat ({@link isAngleShortOfFlat}). */
export function isAngledFoldOp(op: FoldOp): boolean {
  return (
    (op.kind === 'valley' || op.kind === 'mountain') &&
    op.angle !== undefined &&
    isAngleShortOfFlat(op.angle)
  );
}

/**
 * A Collapse that folds a crease short of flat: an angle on a crease or a new
 * crease it names (`implementation-plans/fold-collapse-fold-angles.md`). Such
 * a step lands 3D; one with no angle lands flat, as every Collapse before
 * angles did.
 */
export function isAngledCollapseOp(op: FoldOp): boolean {
  return (
    op.kind === 'collapse' &&
    [...op.creases, ...(op.newCreases ?? [])].some(
      ({ angle }) => angle !== undefined && isAngleShortOfFlat(angle)
    )
  );
}

/**
 * Whether a step's path, the first step first, holds an angled op — a fold
 * or a Collapse short of flat; a locked step holds none it can read.
 */
export function foldPathHoldsAngle(path: readonly FoldStepNode[] | null): boolean {
  return (
    path?.some(({ op }) => op !== undefined && (isAngledFoldOp(op) || isAngledCollapseOp(op))) ??
    false
  );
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

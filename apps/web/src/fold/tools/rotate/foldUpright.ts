/**
 * Set upright in the 3D Rotate window (`implementation-plans/fold-3d-hold-still.md`,
 * section 6, L10, section 15): the direction pointing up on screen becomes the
 * model's up, the table's normal, and the picture does not move.
 *
 * What is on screen is the model turned by the pending turn T·P, seen through
 * the eye's orbit O: `R(O) · T · P · H`. A press brings the eye to the level
 * front view (`FOLD_FRONT_VIEW`), where screen up is the table's normal, sets
 * T back to none, and folds both into the pending turn:
 * `P' = R(front)ᵀ · R(O) · T · P`, so the picture after it,
 * `R(front) · P' · H`, is the picture before it. A second press does the same
 * from there, and changes nothing.
 *
 * O is the orbit's alone, never the pane's 2D turn on screen: that roll stays
 * on the 2D camera (Fold's pane never turns its 2D camera today: its fit
 * starts every frame at no turn, and no Fold input turns it).
 *
 * Pure.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import {
  FOLD_FRONT_VIEW,
  foldOrbitRotation,
  type FoldOrbitAngles,
} from '../../canvas/placed/foldPlacedCamera';
import { pendingTurnRotation } from '../../../paper3d/turn/turnGimbal';

/** P after a press with the eye at `orbit` and `turn` and `upright` pending: `R(front)ᵀ · R(O) · T · P`. */
export function foldUprightAfter(
  orbit: FoldOrbitAngles,
  turn: FoldTurn3d,
  upright: Mat3 | null
): Mat3 {
  return multiplyMat3(
    transposeMat3(foldOrbitRotation(FOLD_FRONT_VIEW)),
    multiplyMat3(foldOrbitRotation(orbit), pendingTurnRotation(turn, upright))
  );
}

/**
 * Set upright in the 3D Rotate window (`implementation-plans/fold-3d-hold-still.md`,
 * section 6, L10): the direction pointing up on screen becomes the model's
 * up, and the picture does not move.
 *
 * What is on screen is the model turned by the pending turn T·P, seen through
 * the eye's orbit O: `R(O) · T · P · H`. A press folds the eye's turn into the
 * pending one, `P' = R(O) · T · P`, sets T back to none and brings the eye to
 * the front view, where `R(front)` is the identity — so the picture after it,
 * `R(front) · P' · H`, is the picture before it. A second press does the same
 * from there.
 *
 * O is the orbit's alone, never the pane's 2D turn on screen: that roll stays
 * on the 2D camera (Fold's pane never turns its 2D camera today: its fit
 * starts every frame at no turn, and no Fold input turns it).
 *
 * Pure.
 */
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import { foldOrbitRotation, type FoldOrbitAngles } from '../../canvas/placed/foldPlacedCamera';
import { foldPendingRotation } from './foldTurnGimbal';

/** P after a press with the eye at `orbit` and `turn` and `upright` pending: `R(O) · T · P`. */
export function foldUprightAfter(
  orbit: FoldOrbitAngles,
  turn: FoldTurn3d,
  upright: Mat3 | null
): Mat3 {
  return multiplyMat3(foldOrbitRotation(orbit), foldPendingRotation(turn, upright));
}

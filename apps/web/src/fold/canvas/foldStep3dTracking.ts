/**
 * What `fold step added` says of a 3D step (`implementation-plans/fold-3d-folds.md`,
 * "Downstream", Analytics): a valley or mountain fold with an angle, or made
 * on 3D paper, says how far it goes, bucketed (`foldStepAngleBucket`), and
 * whether its line was picked on paper on the table or standing off it. A
 * flat-only step says neither, so a flat folder's events are unchanged.
 *
 * Which part of the angle control set the angle (`fold_angle_input`) is the
 * control's to say: the caller passes it once the control reports it.
 *
 * Pure: no React, no store.
 */
import { foldStepAngleBucket, type FoldStep3dDetails } from '../../analytics/trackFold';
import type { FoldStepAngleInput } from '../../analytics/events';
import type { FoldPlaneFrame } from '../engine/foldEngineSpatialWire';
import { isTablePlane } from './placed/foldTablePlane';

// The table's predicate lives beside the 3D pane, which asks it too; these
// stay importable from here.
export { foldPlacedPlaneFrame, isTablePlane } from './placed/foldTablePlane';

/**
 * A committed op's 3D details, or none for a flat-only step: `parentPlaced`
 * says the state it was folded on is 3D, `plane` the plane its line was
 * picked on, in Fold's model frame (`foldPlacedPlaneFrame`; not needed on flat
 * paper, which is the table).
 */
export function foldStep3dDetails(
  op: { kind: string; angle?: number },
  parentPlaced: boolean,
  plane: Pick<FoldPlaneFrame, 'origin' | 'up'> | null | undefined,
  angleInput?: FoldStepAngleInput
): FoldStep3dDetails | undefined {
  if (op.kind !== 'valley' && op.kind !== 'mountain') return undefined;
  if (op.angle === undefined && !parentPlaced) return undefined;
  // Flat paper lies on the table; 3D paper's plane is the pick's, unsaid while it is not known.
  const where = !parentPlaced ? 'table' : plane ? (isTablePlane(plane) ? 'table' : 'raised') : undefined;
  return {
    angle: foldStepAngleBucket(op.angle ?? 180),
    ...(where ? { plane: where } : {}),
    ...(angleInput ? { angleInput } : {}),
  };
}

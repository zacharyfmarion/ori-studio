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
import { planeFrame } from '../../paper3d/folded3dModelReader';
import type { FoldPlaneFrame } from '../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../engine/foldEngineWire';
import { foldKernelFrame, kernelDirectionToModel, kernelToModel } from './placed/foldPlacedCamera';
import { FOLD_KERNEL_TOLERANCES } from './placed/foldPlacedCpuScene';

/**
 * Whether a plane, in Fold's model frame (sheet units, the sheet's longer
 * side 1), is the table's: level and at z = 0 within Edit's tolerances, as
 * D12 puts paper on the table — its up within `angle_radians` of ±z, its
 * origin within `distance_relative` of the sheet of z = 0.
 */
export function isTablePlane(frame: Pick<FoldPlaneFrame, 'origin' | 'up'>): boolean {
  const { angle_radians: angle, distance_relative: distance } = FOLD_KERNEL_TOLERANCES;
  return Math.hypot(frame.up[0], frame.up[1]) <= Math.sin(angle) && Math.abs(frame.origin[2]) <= distance;
}

/**
 * A 3D state's plane, by its index among the state's planes (a pick's
 * `placed.plane`), in Fold's model frame; null for no such plane.
 */
export function foldPlacedPlaneFrame(scene: FoldPlacedScene, plane: number): Pick<FoldPlaneFrame, 'origin' | 'up'> | null {
  const { render } = scene.spatial;
  if (!(plane >= 0 && plane < render.plane_count)) return null;
  const kernel = foldKernelFrame(scene.spatial);
  const frame = planeFrame(render, plane);
  return { origin: kernelToModel(kernel, frame.origin), up: kernelDirectionToModel(kernel, frame.up) };
}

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

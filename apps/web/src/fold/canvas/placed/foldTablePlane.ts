/**
 * Whether paper lies on the table (`implementation-plans/fold-3d-folds.md`,
 * D12), the plane of the paper that stayed: the one predicate the
 * analytics' `plane` asks.
 *
 * Pure: no React, no store.
 */
import { planeFrame } from '../../../paper3d/folded3dModelReader';
import type { FoldPlaneFrame, FoldSpatialScene } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import { foldKernelFrame, kernelDirectionToModel, kernelToModel } from './foldPlacedCamera';
import { FOLD_KERNEL_TOLERANCES } from './foldPlacedCpuScene';

/**
 * Whether a plane, in Fold's model frame (sheet units, the sheet's longer
 * side 1), is the table's: level and at z = 0 within Edit's tolerances, as
 * D12 puts paper on the table — its up within `angle_radians` of ±z, its
 * origin within `distance_relative` of the sheet of z = 0.
 */
export function isTablePlane(frame: Pick<FoldPlaneFrame, 'origin' | 'up'>): boolean {
  const { angle_radians: angle, distance_relative: distance } = FOLD_KERNEL_TOLERANCES;
  return (
    Math.hypot(frame.up[0], frame.up[1]) <= Math.sin(angle) && Math.abs(frame.origin[2]) <= distance
  );
}

/**
 * A 3D state's plane, by its index among the state's planes (a pick's
 * `placed.plane`), in Fold's model frame; null for no such plane.
 */
export function foldSpatialPlaneFrame(
  spatial: Pick<FoldSpatialScene, 'render' | 'model_to_kernel'>,
  plane: number
): Pick<FoldPlaneFrame, 'origin' | 'up'> | null {
  const { render } = spatial;
  if (!(plane >= 0 && plane < render.plane_count)) return null;
  const kernel = foldKernelFrame(spatial);
  const frame = planeFrame(render, plane);
  return {
    origin: kernelToModel(kernel, frame.origin),
    up: kernelDirectionToModel(kernel, frame.up),
  };
}

/** {@link foldSpatialPlaneFrame} of a 3D state's scene. */
export function foldPlacedPlaneFrame(
  scene: FoldPlacedScene,
  plane: number
): Pick<FoldPlaneFrame, 'origin' | 'up'> | null {
  return foldSpatialPlaneFrame(scene.spatial, plane);
}

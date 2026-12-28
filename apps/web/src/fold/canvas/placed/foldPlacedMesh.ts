/**
 * A 3D state's mesh for the folded pane (`implementation-plans/fold-3d-folds.md`,
 * "The 3D paper core", Fold's side): the core's rest-pose material mesh, which
 * needs no spread solve, so the first frame waits for nothing
 * (`spatialRestMesh`, #702); the skins mesh where the material path refuses
 * the state (its budgets, "Measured"); none past the core's vertex budget.
 *
 * The material is prepared once per scene and shared with the spread's solve
 * and mesh (`spatialSource`, which Edit's and the Diagram's 3D spreads use),
 * so spreading a state prepares nothing twice.
 *
 * Pure: no React, no worker.
 */
import { spatialSource } from '../../../cp-workspace/folded/folded3dSpread';
import { folded3dMesh, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { spatialRestMesh } from '../../../paper3d/folded3dMaterial';
import { modelCentroid } from '../../../paper3d/folded3dModelReader';
import type { FoldSpatialScene } from '../../engine/foldEngineSpatialWire';
import {
  foldKernelFrame,
  foldPlacedPivot,
  type FoldKernelFrame,
  type FoldPlacedPivot,
} from './foldPlacedCamera';
import type { Mat3 } from '@treemaker/origami-simulator';

/** A 3D state's picture, built once per scene. */
export interface FoldPlacedMesh {
  mesh: Folded3dMesh;
  /** Which path drew it: `material` takes the core's spread and picks; `skins` is the fallback. */
  kind: 'material' | 'skins';
  kernel: FoldKernelFrame;
  /**
   * The payload's centroid in the kernel frame: what the mesh's positions are
   * relative to, and what the camera turns about unless its frame was taken
   * from another state's mesh (`foldCameraFrame`).
   */
  centroid: readonly [number, number, number];
}

/** The scene's mesh: material at rest, else skins; null when neither fits the core's budgets. */
export function foldPlacedMesh(spatial: FoldSpatialScene): FoldPlacedMesh | null {
  const { render, aux_lines: aux } = spatial;
  const kernel = foldKernelFrame(spatial);
  const centroid = modelCentroid(render);
  try {
    return {
      mesh: spatialRestMesh(render, spatialSource(render), aux),
      kind: 'material',
      kernel,
      centroid,
    };
  } catch {
    // A state the material path refuses (its budgets): the skins mesh draws it, with no spread.
  }
  // With its runs, which the picks' fills tint it by (`skinsFaceFills.ts`).
  const skins = folded3dMesh(render, aux, { faceRuns: true });
  return skins.kind === 'mesh' ? { mesh: skins.mesh, kind: 'skins', kernel, centroid } : null;
}

/** The pivot of a mesh in its own frame (`foldMeshFrame`), under a home camera. */
export function foldMeshPivot(placed: FoldPlacedMesh, home: Mat3): FoldPlacedPivot {
  return foldPlacedPivot(placed.kernel, home, placed.centroid, placed.mesh.radius);
}

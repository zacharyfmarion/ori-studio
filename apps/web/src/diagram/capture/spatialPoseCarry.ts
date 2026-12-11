/**
 * The 3D pose carry (`implementation-plans/diagram-copy-step-view.md`): the
 * flat pose carry's vote (`poseCarry.ts`) over a 3D model. Each sample of the
 * paper sits on a face in both steps' models; each face's frame in each model
 * implies the rotation from one model to the other; the rotation most of the
 * paper agrees on is the one the view is carried by.
 *
 * CONTRACT STUB: the signatures and the doc comments are the contract the
 * Copy view from build codes against; the bodies are built in its core lane.
 *
 * Pure: no React, no store, no engine.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';

/** A point on the paper, centred on the paper's box. */
type PaperPoint = readonly [number, number];

/**
 * A 3D model's paper: each face's outline on the paper, and its frame in the
 * model — the rotation that carries the paper's axes (x, y and the front's
 * normal) onto the face's in the coordinates the step's camera looks at, or
 * null for a face that cannot be fitted.
 */
export interface SpatialPaperMap {
  faces: readonly { ring: readonly PaperPoint[]; frame: Mat3 | null }[];
  /** The paper's extent: its box is centred on the origin. */
  width: number;
  height: number;
}

/**
 * A folded model's paper (`material`: each vertex on the sheet and in the
 * model, and each face's ring), or null for a model kept without it.
 */
export function spatialPaperMapOf(model: OristudioCpFolded3dRenderModel): SpatialPaperMap | null {
  void model;
  throw new Error('spatialPaperMapOf: contract stub, built in the core lane');
}

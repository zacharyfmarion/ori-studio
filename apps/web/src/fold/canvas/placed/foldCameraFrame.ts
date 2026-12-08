/**
 * What the folded pane's 3D camera turns about and stands back from
 * (`implementation-plans/fold-3d-folds.md`, "The pane turns 3D", Camera;
 * owner, 2026-11-30: "the part not moving ... staying fixed on the bottom"):
 * a point and a radius taken from one state's mesh, and kept from one state
 * to the next while the two are one fold apart, so the paper the fold did not
 * move holds its place on screen at any orbit.
 *
 * The camera draws the point it turns about where the pane draws its foot in
 * the held face's plane (`foldPlacedCamera`), so a point that moves slides the whole
 * picture wherever the eye is off the front view; and it stands 3.2 radii back
 * (`cameraUniforms`), so a radius that changes moves the eye. Every new answer
 * of a fold's angle moves both: a mesh's centroid and its reach follow the
 * paper that moved. A kept frame is the same camera, and only that paper moves.
 *
 * Pure: no React, no worker.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../../../engine/oristudioCpTypes';
import { toSimBasis, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import {
  foldPlacedPivot,
  type FoldKernelFrame,
  type FoldPlacedPivot,
  type Vec3,
} from './foldPlacedCamera';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import { isFrameMotionIdentity, type FoldFrameMotion } from './foldPlacedViews';
import { foldShownKey, type FoldShownAt } from './foldShownFrames';

/** The camera's frame: what it turns about, and how far back it stands. */
export interface FoldCameraFrame {
  /** The kernel frame `centre` is in: the sheet's, the same for every state of a sequence. */
  kernel: FoldKernelFrame;
  /** What the camera turns about, kernel units: the centroid of the mesh the frame was taken from. */
  centre: Vec3;
  /** That mesh's bounding radius, kernel units: the eye stands 3.2 of them back (`cameraUniforms`). */
  radius: number;
}

/** A mesh's own frame: its centroid, its bounding radius. */
export function foldMeshFrame(built: FoldPlacedMesh): FoldCameraFrame {
  return { kernel: built.kernel, centre: built.centroid, radius: built.mesh.radius };
}

/** The pivot the 2D camera places a frame's centre by (`foldPlacedCamera`), under a home camera. */
export function foldFramePivot(frame: FoldCameraFrame, home: Mat3): FoldPlacedPivot {
  return foldPlacedPivot(frame.kernel, home, frame.centre, frame.radius);
}

/**
 * A mesh drawn in a frame taken from another mesh: the core's camera turns
 * about the frame's centre and stands back by its radius, which it reads off
 * the mesh it draws (`Folded3dMesh.center` and `radius`). The mesh itself,
 * untouched, in its own frame; its positions, and what is measured from them,
 * stay relative to its own centroid.
 */
export function foldFramedMesh(
  mesh: Folded3dMesh,
  built: Pick<FoldPlacedMesh, 'centroid'>,
  frame: FoldCameraFrame
): Folded3dMesh {
  const [dx, dy, dz] = toSimBasis([
    frame.centre[0] - built.centroid[0],
    frame.centre[1] - built.centroid[1],
    frame.centre[2] - built.centroid[2],
  ]);
  if (dx === 0 && dy === 0 && dz === 0 && frame.radius === mesh.radius) return mesh;
  return {
    ...mesh,
    center: [mesh.center[0] + dx, mesh.center[1] + dy, mesh.center[2] + dz],
    radius: frame.radius,
  };
}

/**
 * How far a model's paper reaches from a point, kernel units: its cells'
 * corners, as `modelRadius` measures the reach from the model's own centroid.
 */
export function foldFrameReach(
  render: Pick<OristudioCpFolded3dRenderModel, 'cell_points'>,
  centre: Vec3
): number {
  let reach = 0;
  const points = render.cell_points;
  for (let at = 0; at + 2 < points.length; at += 3) {
    reach = Math.max(
      reach,
      Math.hypot(points[at]! - centre[0], points[at + 1]! - centre[1], points[at + 2]! - centre[2])
    );
  }
  return reach;
}

/**
 * The farthest a kept frame holds a model's paper from its centre, in its
 * radii. The core keeps depth to two radii either side of the centre
 * (`cameraUniforms`' `depthRange`) and the eye stands 3.2 back, so paper
 * within 1.5 is drawn whole and never comes near the eye. A model that has
 * grown past it takes a frame of its own.
 */
export const FOLD_FRAME_REACH = 1.5;

/** Whether `parent` is the state `child` was folded from: a preview is folded from the step on screen. */
function foldedFrom(
  child: FoldShownAt,
  parent: FoldShownAt,
  parentOf: (id: string) => string | null | undefined
): boolean {
  if (parent.preview) return false;
  if (child.preview) return child.cursor === parent.cursor;
  return child.cursor !== null && parentOf(child.cursor) === parent.cursor;
}

/** The state a shown state was folded from: the step on screen for a preview; undefined for the sheet, or a step not on the tree. */
function foldedFromId(
  shown: FoldShownAt,
  parentOf: (id: string) => string | null | undefined
): string | null | undefined {
  if (shown.preview) return shown.cursor;
  return shown.cursor === null ? undefined : parentOf(shown.cursor);
}

/**
 * Whether two states the pane shows are one fold apart: the same state, one
 * folded from the other (a preview of the step on screen, a step and the step
 * after it), or two folds of one state (two answers of one fold's angle, or an
 * answer and the step it was committed as). The paper a fold leaves where it
 * was is the paper the two share.
 */
export function foldOneFoldApart(
  a: FoldShownAt,
  b: FoldShownAt,
  parentOf: (id: string) => string | null | undefined
): boolean {
  if (foldShownKey(a) === foldShownKey(b)) return true;
  if (foldedFrom(a, b, parentOf) || foldedFrom(b, a, parentOf)) return true;
  const from = foldedFromId(a, parentOf);
  return from !== undefined && from === foldedFromId(b, parentOf);
}

/** The frame the camera holds, and the state it was last kept for. */
export interface FoldHeldFrame {
  frame: FoldCameraFrame;
  sequence: string;
  /** Its frame key ({@link FoldFrameNext.frameKey}). */
  frameKey: string;
  shown: FoldShownAt;
}

/** What the camera needs of the next 3D state shown to decide its frame. */
export interface FoldFrameNext {
  sequence: string;
  /**
   * The untilted home camera's key: the step's view turned over and rotated
   * (`foldUntiltedHomeRotation`), never a 3D turn's tilt. A 3D turn moves no
   * paper and is one step from its parent, so it keeps the frame and turns
   * the model in place (`implementation-plans/fold-3d-hold-still.md`, L14);
   * Turn over and Rotate change the key, and take a frame of their own.
   */
  frameKey: string;
  shown: FoldShownAt;
  /** Its mesh's own frame (`foldMeshFrame`). */
  own: FoldCameraFrame;
  /** How far its paper reaches from a point, kernel units (`foldFrameReach`). */
  reach: (centre: Vec3) => number;
  /** A step's parent on the tree (`FoldStep.parent`): null for a first step, undefined for no such step. */
  parentOf: (id: string) => string | null | undefined;
  /** How the frame of a state shown before maps to the next one's (`foldShownFrameMotion`). */
  motion: (from: FoldShownAt) => FoldFrameMotion;
}

/**
 * The frame the camera draws the next 3D state in: the one it holds, while
 * the two states are one fold apart in one frame — the same sequence, the
 * untilted home camera unturned ({@link FoldFrameNext.frameKey}), no re-base
 * between them (D5) — and the next state's paper lies within
 * {@link FOLD_FRAME_REACH} of it; otherwise the state's own. A timeline
 * jump, Turn over, Rotate and a re-base take the new state's own frame: the
 * switch eases the camera across those (`foldPaneSwitch`), and the pane fits
 * a jump that lands off screen. A 3D turn keeps it.
 */
export function foldNextFrame(held: FoldHeldFrame | null, next: FoldFrameNext): FoldCameraFrame {
  if (!held || held.sequence !== next.sequence || held.frameKey !== next.frameKey) return next.own;
  if (!foldOneFoldApart(held.shown, next.shown, next.parentOf)) return next.own;
  if (!isFrameMotionIdentity(next.motion(held.shown))) return next.own;
  if (next.reach(held.frame.centre) > FOLD_FRAME_REACH * held.frame.radius) return next.own;
  return held.frame;
}

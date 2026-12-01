/**
 * A 3D state painted without the worker's GPU (`implementation-plans/fold-3d-folds.md`,
 * "The 3D paper core", No-GPU paths): where the worker cannot render
 * (WebKitGTK, `simulator/workerGpuSupport.ts`), the core's vector scene of
 * the state (`folded3dPaperScene`, the picture builder cards, the Diagram
 * and export draw from) is painted on `PaperPane`'s own main-thread canvas.
 *
 * Same camera: the scene is built at the camera the worker would be asked
 * for ({@link foldPlacedCameraUniforms}, the worker's `drawnCamera` at full
 * size), in that frame's device px, and carried into the pane's user space
 * through the inverse of the 2D camera (`userView`), which the pane's
 * painter maps back to the same device px. Same geometry: the mesh the GPU
 * would draw, posed at the spread it would be posed at (`foldPosedMesh`).
 *
 * Under the pane's pan and zoom the picture in user space does not change:
 * a pan only moves the principal point and a zoom only scales about it,
 * which the 2D camera does to user space too. So it is rebuilt only when the
 * orbit, the mesh or the pivot's place moves (`foldPlacedCpuKey`).
 *
 * Pure: no React, no DOM, no worker.
 */
import type { CameraUniforms } from '@treemaker/origami-simulator';
import type { FoldedFaceInk } from '../../../cp-workspace/adapters/cpFoldedToScene';
import type { ViewTransform } from '../../../cp-workspace/renderer/types';
import type { OristudioCpFold3dTolerances, OristudioCpFolded3dRenderModel } from '../../../engine/oristudioCpTypes';
import type { PaperItem, PaperScene, ScenePoint } from '../../../lib/paper/paperScene';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { folded3dPaperScene } from '../../../paper3d/folded3dScene';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { skinsFaceCount } from '../../../paper3d/skinsFaceFills';
import { resolveSpatialFaceTints, type SpatialFaceFills } from '../../../paper3d/spatialFaceFills';

/**
 * Edit's kernel tolerances, `Fold3dTolerances::DEFAULT`: the bar Fold's 3D
 * states are judged by (D12), and the coplanar band the skins mesh's vector
 * scene splits planes at (`folded3dCoplanarEpsilon`). The material mesh's
 * scene does not read them.
 */
export const FOLD_KERNEL_TOLERANCES: OristudioCpFold3dTolerances = {
  angle_radians: 1e-7,
  distance_relative: 1e-6,
  flat_snap_degrees: 1e-6,
  overlap_area_relative: 1e-9,
};

/** The inverse of an affine map of the plane: device px back to user space. */
function inverse(view: ViewTransform): (p: readonly [number, number]) => ScenePoint {
  const { origin, ex, ey } = view;
  const det = ex[0] * ey[1] - ex[1] * ey[0];
  return ([x, y]) => {
    const dx = x - origin[0];
    const dy = y - origin[1];
    return [(ey[1] * dx - ey[0] * dy) / det, (ex[0] * dy - ex[1] * dx) / det];
  };
}

function mapItem(item: PaperItem, back: (p: readonly [number, number]) => ScenePoint): PaperItem {
  switch (item.kind) {
    case 'face':
      return { ...item, rings: item.rings.map((ring) => ring.map(back)) };
    case 'line':
      return {
        ...item,
        a: back(item.a),
        b: back(item.b),
        ...(item.whole ? { whole: { ...item.whole, a: back(item.whole.a), b: back(item.whole.b) } } : {}),
      };
    case 'markup':
      return item;
  }
}

/**
 * The state's picture at `camera` (device px of the pane's frame, built by
 * {@link foldPlacedCameraUniforms}), in the pane's user space under the 2D
 * camera `userView` of the same frame: what `PaperPane` paints as its scene.
 */
export function foldPlacedCpuScene(
  mesh: Folded3dMesh,
  model: OristudioCpFolded3dRenderModel,
  camera: CameraUniforms,
  userView: ViewTransform,
  style: PaperStyle
): PaperScene {
  const scene = folded3dPaperScene(mesh, model, camera, {
    style,
    markHidden: true,
    tolerances: FOLD_KERNEL_TOLERANCES,
    displayStyle: 'Paper5',
  });
  const back = inverse(userView);
  const scale = Math.hypot(userView.ex[0], userView.ex[1]) || 1;
  const corners = [
    back([scene.bounds.minX, scene.bounds.minY]),
    back([scene.bounds.maxX, scene.bounds.minY]),
    back([scene.bounds.minX, scene.bounds.maxY]),
    back([scene.bounds.maxX, scene.bounds.maxY]),
  ];
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return {
    bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
    sheet: scene.sheet / scale,
    items: scene.items.map((item) => mapItem(item, back)),
  };
}

/**
 * What the picture in user space depends on: the mesh and its pose, the
 * orbit (its own roll, not the 2D camera's turn), the style it is lit by, and
 * where the pivot is drawn when a camera following a re-base moves it off its
 * own place. Pan and zoom are not in it.
 */
export interface FoldPlacedCpuInputs {
  mesh: Folded3dMesh;
  amount: number;
  orbit: { yaw: number; pitch: number; roll?: number; orient?: unknown };
  style: PaperStyle;
  /** The pivot's place in user space while a re-base is followed; null at its own place. */
  pivotAt: readonly [number, number] | null;
}

/** Whether two pictures' inputs draw the same picture in user space. */
export function sameFoldPlacedCpuPicture(a: FoldPlacedCpuInputs | null, b: FoldPlacedCpuInputs): boolean {
  return (
    a !== null &&
    a.mesh === b.mesh &&
    a.amount === b.amount &&
    a.style === b.style &&
    a.orbit.yaw === b.orbit.yaw &&
    a.orbit.pitch === b.orbit.pitch &&
    (a.orbit.roll ?? 0) === (b.orbit.roll ?? 0) &&
    a.orbit.orient === b.orbit.orient &&
    (a.pivotAt === b.pivotAt || (a.pivotAt !== null && b.pivotAt !== null && a.pivotAt[0] === b.pivotAt[0] && a.pivotAt[1] === b.pivotAt[1]))
  );
}

/**
 * The 3D layer's face fills (`setFaceFills` on the GPU path: paper of other
 * planes than the picks' dimmed, a refusal's faces inked) as the painter's
 * per-face overrides on the main-thread picture. The scene's faces
 * (`PaperFaceItem.face`) are the faces the fills name: the material mesh's
 * faces, or on a skins mesh the kernel faces its slots draw, which are the
 * same render-model faces. The painter mixes a face's lit paper toward its
 * tint as the GPU does, so each face takes its fills' composite
 * (`resolveSpatialFaceTints`).
 */
export function foldPlacedCpuFaceInks(
  fills: SpatialFaceFills | null,
  mesh: Folded3dMesh
): ReadonlyMap<number, FoldedFaceInk> | undefined {
  if (!fills?.length) return undefined;
  const tints = resolveSpatialFaceTints(fills, mesh.spatial ? mesh.spatial.ranges.length : skinsFaceCount(mesh.slots.face));
  if (!tints) return undefined;
  const faces = new Map<number, FoldedFaceInk>();
  tints.forEach((tint, face) => {
    if (tint) faces.set(face, { tint: [tint[0], tint[1], tint[2], tint[3]] });
  });
  return faces;
}

/** A device px of the frame `userView` draws, in the pane's user space. */
export function foldUserPointOf(userView: ViewTransform, device: readonly [number, number]): ScenePoint {
  return inverse(userView)(device);
}

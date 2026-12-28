/**
 * Whether the paper is drawn at a point of a painted frame: the rings'
 * coverage test (`implementation-plans/fold-3d-hold-still.md`, L5), by which
 * a far half of a ring that the paper covers is not there to grab. Fold's
 * folded pane and Pose's 3D view ask it of the mesh each draws, posed at the
 * spread drawn (`posedMesh`). It moved out of Fold's `useFoldPlacedPane` with
 * no logic change (`implementation-plans/pose-floor-rotation.md`, L20), so
 * the two cannot drift: the paper's triangles, read once per posed mesh, and
 * the front-most face under the point through the frame's own camera.
 *
 * Pure but for its cache.
 */
import {
  frontmostFaceAt,
  type CameraUniforms,
  type PickTopology,
} from '@treemaker/origami-simulator';
import type { Folded3dMesh } from './folded3dMesh';

/** Whether `posed` is drawn at `point`, drawn px, of the frame painted with `camera`. */
export type PaperCoverage = (
  posed: Folded3dMesh,
  camera: CameraUniforms,
  point: readonly [number, number]
) => boolean;

/** The paper's triangles, as `frontmostFaceAt` reads them: which face each is does not matter, only that it is paper. */
function coverageTopology(mesh: Folded3dMesh): PickTopology {
  const indices = mesh.topology.faceIndices;
  return { indices, faceGroups: new Int32Array(indices.length / 3) };
}

/** A coverage test with its own cache of the last posed mesh's triangles. */
export function paperCoverage(): PaperCoverage {
  let kept: { mesh: Folded3dMesh; topology: PickTopology } | null = null;
  return (posed, camera, point) => {
    if (!kept || kept.mesh !== posed) kept = { mesh: posed, topology: coverageTopology(posed) };
    const at = { x: point[0], y: point[1] };
    return (
      frontmostFaceAt(posed.positions, kept.topology, camera, at, { perspective: true }) !== null
    );
  };
}

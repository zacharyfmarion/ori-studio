import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { projectViewPoint, toViewSpace } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { drawnCamera } from '../simulator/simulatorSession';
import { DEFAULT_FOLDED_3D_CAMERA } from './folded3dCamera';
import { folded3dMesh, type Folded3dMesh } from './folded3dMesh';
import { folded3dWindowView } from './folded3dWindow';
import { paperCoverage } from './paperCoverage';

/**
 * The rings' coverage test (`implementation-plans/fold-3d-hold-still.md`, L5),
 * shared by Fold's pane and Pose's 3D view: over the kernel's own two-face
 * hinge, through the camera the worker draws it with.
 */

const HINGE = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'hinge_90.rendermodel.json'),
    'utf8'
  )
) as OristudioCpFolded3dRenderModel;

function meshOf(model: OristudioCpFolded3dRenderModel): Folded3dMesh {
  const built = folded3dMesh(model);
  if (built.kind !== 'mesh') throw new Error('the fixture did not mesh');
  return built.mesh;
}

const MESH = meshOf(HINGE);
const SIZE = 800;
const CAMERA = drawnCamera(
  {
    view: folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA),
    center: MESH.center,
    radius: MESH.radius,
    width: SIZE,
    height: SIZE,
  },
  SIZE,
  SIZE
);

/** Where the middle of the mesh's first triangle is drawn, drawn px. */
function firstTriangleMiddle(mesh: Folded3dMesh): [number, number] {
  const corners = [0, 1, 2].map((k) => mesh.topology.faceIndices[k]!);
  const at = [0, 1, 2].map(
    (axis) => corners.reduce((sum, vertex) => sum + mesh.positions[vertex * 3 + axis]!, 0) / 3
  );
  const [x, y] = projectViewPoint(toViewSpace(at[0]!, at[1]!, at[2]!, CAMERA), CAMERA);
  return [x, y];
}

describe('paperCoverage', () => {
  it('finds the paper where a triangle of it is drawn, and none in the frame’s corner', () => {
    const covers = paperCoverage();
    expect(covers(MESH, CAMERA, firstTriangleMiddle(MESH))).toBe(true);
    expect(covers(MESH, CAMERA, [1, 1])).toBe(false);
  });

  it('asks of the mesh it is handed, posed or not: a mesh moved away covers nothing there', () => {
    const covers = paperCoverage();
    const point = firstTriangleMiddle(MESH);
    expect(covers(MESH, CAMERA, point)).toBe(true);
    const moved: Folded3dMesh = {
      ...MESH,
      positions: Float32Array.from(MESH.positions, (v, i) =>
        i % 3 === 0 ? v + 10 * MESH.radius : v
      ),
    };
    expect(covers(moved, CAMERA, point)).toBe(false);
    expect(covers(MESH, CAMERA, point)).toBe(true);
  });
});

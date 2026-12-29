// Poses kept from before quads had a rule for a tie (`formerCuts.ts`): the meshes
// they were made on are told from today's, and they still fit the paper.
import { describe, expect, it } from 'vitest';
import { makeMiura } from '../bench/fixtures.js';
import {
  createSolverShape,
  EDGES_RECUT_KEY,
  formerMeshesOf,
  OrigamiModel,
  prepareFoldModel,
  ReferenceSolver,
  shapeFromFormerMesh,
  type FormerMesh,
  type SolverShape,
} from '../src/index.js';
import { maxPositionDelta } from '../src/testing.js';
import type { FoldAssignment, FoldDocument, PreparedOrigamiModel } from '../src/types.js';

const COLUMNS = [0, 2, 5, 7, 10];
const ROWS = [0, 3, 5, 8];

/**
 * Rectangles, folded across and down as a map is. Upright and in whole numbers,
 * so both cuts of one come out alike to the last digit in every engine, where the
 * former rule took the first: from the corner a face is listed from. Every other
 * face is listed from one that is not on today's cut.
 */
function map(): FoldDocument {
  const at = (row: number, column: number) => row * COLUMNS.length + column;
  const edges: [number, number][] = [];
  const assignment: FoldAssignment[] = [];
  const faces: number[][] = [];
  ROWS.forEach((_, row) =>
    COLUMNS.forEach((_, column) => {
      const right = column + 1 < COLUMNS.length;
      const up = row + 1 < ROWS.length;
      if (right) {
        edges.push([at(row, column), at(row, column + 1)]);
        assignment.push(row === 0 || !up ? 'B' : (row + column) % 2 ? 'M' : 'V');
      }
      if (up) {
        edges.push([at(row, column), at(row + 1, column)]);
        assignment.push(column === 0 || !right ? 'B' : column % 2 ? 'M' : 'V');
      }
      if (!right || !up) return;
      const ring = [
        at(row, column),
        at(row, column + 1),
        at(row + 1, column + 1),
        at(row + 1, column),
      ];
      faces.push((row + column) % 2 ? ring : [...ring.slice(1), ring[0]!]);
    })
  );
  return {
    vertices_coords: ROWS.flatMap((y) => COLUMNS.map((x) => [x, y])),
    edges_vertices: edges,
    edges_assignment: assignment,
    edges_foldAngle: assignment.map((kind) => (kind === 'M' ? -180 : kind === 'V' ? 180 : null)),
    faces_vertices: faces,
  };
}

const triangles = (indices: Uint32Array): number[][] =>
  Array.from({ length: indices.length / 3 }, (_, face) => [
    ...indices.subarray(face * 3, face * 3 + 3),
  ]);

/** The one former mesh of a sheet every engine cut alike. */
function onlyFormerMeshOf(prepared: PreparedOrigamiModel): FormerMesh {
  const meshes = formerMeshesOf(prepared);
  expect(meshes).toHaveLength(1);
  return meshes[0]!;
}

/** A former mesh as a model of its own, its nodes, edges and creases numbered as `prepared`'s are. */
function modelOn(prepared: PreparedOrigamiModel, mesh: FormerMesh): OrigamiModel {
  return new OrigamiModel(
    prepareFoldModel(
      {
        ...prepared.fold,
        edges_vertices: mesh.edgesVertices,
        faces_vertices: triangles(mesh.indices),
      },
      { triangulate: false }
    )
  );
}

/** The map folded a little way on a mesh, with a corner pulled over and kept there. */
function posedOn(model: OrigamiModel): SolverShape {
  const solver = new ReferenceSolver(model, { foldPercent: 20 });
  solver.step(1500);
  const corner = model.prepared.vertexCount - 1;
  const [x, y, z] = model.positions.subarray(corner * 3);
  solver.beginPull({
    nodes: [corner, corner, corner],
    weights: [1, 0, 0],
    ray: { origin: [x! + 0.1, y! + 5, z!], direction: [0, -1, 0] },
  });
  solver.step(500);
  solver.endPull('keep');
  const shape = createSolverShape(model.prepared.vertexCount, model.prepared.creaseParams.length);
  solver.readShape(shape);
  return shape;
}

describe('the meshes a sheet had before quads had a tie rule', () => {
  it('are told by the diagonals that were cut the other way, through a second preparation', () => {
    const once = prepareFoldModel(map());
    const { recut } = onlyFormerMeshOf(once);
    expect(recut).toHaveLength(6);
    for (const edge of recut) expect(once.edgesFacet[edge]).toBe(true);

    expect(once.fold[EDGES_RECUT_KEY]).toEqual(once.edgesRecut);
    expect(prepareFoldModel(once.fold, { triangulate: false }).edgesRecut).toEqual(once.edgesRecut);
  });

  it('are none but today’s where no cut was a tie', () => {
    const prepared = prepareFoldModel(makeMiura(3, 3));
    expect(prepared.edgesRecut).toBeUndefined();
    expect(formerMeshesOf(prepared)).toEqual([]);
  });

  it('have this engine’s own among them, when it rounds as none of the known ones do', () => {
    // It makes the diagonal from a rectangle's leftmost corner, today's, a hair
    // too long, and so took the other in every face.
    const { hypot } = Math;
    Math.hypot = (x, y, z) => hypot(x!, y!, z!) * (x! * z! > 0 ? 1 + 1e-12 : 1);
    try {
      const prepared = prepareFoldModel(map());
      const recut = formerMeshesOf(prepared).map((mesh) => mesh.recut.length);
      expect(recut).toEqual([map().faces_vertices.length, 6]);
    } finally {
      Math.hypot = hypot;
    }
  });

  it('cut each tied face from the corner it is listed from, and wind as today’s does', () => {
    const sheet = map();
    const prepared = prepareFoldModel(sheet);
    const former = onlyFormerMeshOf(prepared);
    const corners = (faces: number[][]) => faces.map((face) => [...face].sort().join()).sort();
    expect(corners(triangles(former.indices))).toEqual(
      corners(
        sheet.faces_vertices.flatMap(([a, b, c, d]) => [
          [a!, b!, c!],
          [a!, c!, d!],
        ])
      )
    );

    const winding = ([a, b, c]: number[]) => {
      const [p, q, r] = [a!, b!, c!].map((node) => sheet.vertices_coords[node]!);
      return Math.sign(
        (q![0]! - p![0]!) * (r![1]! - p![1]!) - (r![0]! - p![0]!) * (q![1]! - p![1]!)
      );
    };
    expect(triangles(former.indices).map(winding)).toEqual(prepared.facesVertices.map(winding));
    // And its edges are its triangles' sides.
    expect(modelOn(prepared, former).diagnostics().warnings).toEqual([]);
  });
});

describe('a shape kept on one of them', () => {
  it('holds still on today’s, where it was left', () => {
    const model = new OrigamiModel(prepareFoldModel(map()));
    const mesh = onlyFormerMeshOf(model.prepared);
    const former = modelOn(model.prepared, mesh);
    const kept = posedOn(former);

    const solver = new ReferenceSolver(model, { foldPercent: 20 });
    solver.writeShape(shapeFromFormerMesh(model, mesh, kept), true);
    const left = former.positions;
    expect(Array.from(model.positions)).toEqual(Array.from(left));
    solver.step(1000);
    expect(maxPositionDelta(model.positions, left)).toBeLessThan(1e-5);
  });

  it('keeps a crease folded past flat on the side it was folded to', () => {
    // Two of the map's faces, the second turned about their shared side to 190°.
    const sheet: FoldDocument = {
      vertices_coords: [
        [0, 0],
        [2, 0],
        [5, 0],
        [5, 3],
        [2, 3],
        [0, 3],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 0],
        [1, 4],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'V'],
      edges_foldAngle: [null, null, null, null, null, null, 180],
      faces_vertices: [
        [0, 1, 4, 5],
        [1, 2, 3, 4],
      ],
    };
    const model = new OrigamiModel(prepareFoldModel(sheet));
    const { creaseParams } = model.prepared;
    const mesh = onlyFormerMeshOf(model.prepared);
    expect(mesh.recut).toHaveLength(2);
    const side = creaseParams.findIndex((crease) => crease.edge === 6);

    for (const angle of [190, -190]) {
      const turn = (angle * Math.PI) / 180;
      const kept = createSolverShape(6, creaseParams.length);
      kept.theta[side] = turn;
      const flat = model.originalPositions;
      for (const node of [2, 3]) {
        const reach = flat[node * 3]! - flat[1 * 3]!;
        kept.offsets[node * 3] = reach * (Math.cos(turn) - 1);
        kept.offsets[node * 3 + 1] = reach * Math.sin(turn);
      }
      const { theta } = shapeFromFormerMesh(model, mesh, kept);
      creaseParams.forEach((_, crease) =>
        expect(theta[crease]).toBeCloseTo(crease === side ? turn : 0, 5)
      );
    }
  });
});

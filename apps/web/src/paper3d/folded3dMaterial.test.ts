import { describe, expect, it } from 'vitest';
import { spatialLayers, type SpatialPlane } from '@oristudio/layer-spread';
import fixture from '../../../../tests/fixtures/fold-angle-3d/spread-strip.render.json';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  spatialRestMesh,
  type SpatialSpreadSolution,
} from './folded3dMaterial';
import {
  projectSpatialMesh,
  pickSpatialMesh,
  spatialPaperScene,
} from './folded3dSpatialScene';
import { modelCentroid } from './folded3dModelReader';
import { toSimBasis } from './folded3dMesh';
import { spatialDrawWork } from './spatialDrawWork';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import type { CameraUniforms } from '@treemaker/origami-simulator';

const model = fixture as OristudioCpFolded3dRenderModel;
const prepared = prepareSpatialMaterial(model);
const solution: SpatialSpreadSolution = {
  version: 'spatial-vector-v1',
  status: 'Solved',
  constraint_residual: 0,
  mean_gap: 0.1,
  max_order_violation: 0,
  displacements: prepared.source.positions.map((_, i) => [
    0.01 * i,
    -0.005 * i,
    0.002 * i,
  ]),
};
const camera: CameraUniforms = {
  center: [0, 0, 0],
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  width: 200,
  height: 200,
  camDist: 3.2,
  scale: 70,
  depthRange: 2,
};

describe('shared spatial material', () => {
  it('retains material identity and all boundary subedges, without cell or triangulation ink', () => {
    expect(prepared.source.positions).toHaveLength(10);
    expect(prepared.input.faces).toHaveLength(4);
    const mesh = spatialMaterialMesh(model, prepared, solution, 1);
    expect(mesh.positions.length / 3).toBe(10);
    expect(mesh.spatial!.ranges).toHaveLength(4);
    const edges = new Set<string>();
    for (let e = 0; e < mesh.topology.edgeIndices.length; e += 2)
      edges.add(
        [...mesh.topology.edgeIndices.slice(e, e + 2)]
          .sort((a, b) => a - b)
          .join(':')
      );
    expect(edges).toEqual(
      new Set(
        prepared.source.edges.map((e) => [...e].sort((a, b) => a - b).join(':'))
      )
    );
    // A crease shared by two faces references the same vertex, not two coincident copies.
    const neighbour = prepared.source.faces.findIndex(
      (ring, f) =>
        f > 0 &&
        ring.filter((v) => prepared.source.faces[0]!.includes(v)).length === 2
    );
    const shared = prepared.source.faces[0]!.filter((v) =>
      prepared.source.faces[neighbour]!.includes(v)
    );
    expect(shared).toHaveLength(2);
    for (const f of [0, neighbour])
      expect([
        ...mesh.topology.faceIndices.slice(
          mesh.spatial!.ranges[f]!.faceIndexStart,
          mesh.spatial!.ranges[f]!.faceIndexStart +
            mesh.spatial!.ranges[f]!.faceIndexCount
        ),
      ]).toEqual(expect.arrayContaining(shared));
  });
  it('is exactly the folded material at zero and doubles the former maximum displacement', () => {
    const zero = spatialMaterialMesh(model, prepared, solution, 0),
      two = spatialMaterialMesh(model, prepared, solution, 2),
      four = spatialMaterialMesh(model, prepared, solution, 4),
      center = modelCentroid(model);
    prepared.source.positions.forEach((p, v) => {
      const rest = toSimBasis(
        p.map((n, i) => n - center[i]!) as [number, number, number]
      );
      const delta = toSimBasis(solution.displacements[v]!);
      rest.forEach((n, i) => {
        expect(zero.positions[3 * v + i]).toBeCloseTo(n, 4);
        expect(two.positions[3 * v + i]).toBeCloseTo(
          n + 2 * prepared.scale * delta[i]!,
          4
        );
        expect(four.positions[3 * v + i]! - n).toBeCloseTo(
          2 * (two.positions[3 * v + i]! - n),
          4
        );
      });
    });
    expect(two.radius).toBe(zero.radius);
    expect(four.radius).toBe(zero.radius);
  });
  it('refuses unknown cells, missing material and excessive mask work before GPU upload', () => {
    expect(() =>
      prepareSpatialMaterial({ ...model, material: undefined })
    ).toThrow();
    expect(() =>
      prepareSpatialMaterial({ ...model, undetermined_cells: 1 })
    ).toThrow();
  });
});

describe('perspective material picks', () => {
  const mesh = spatialMaterialMesh(model, prepared, solution, 1);
  // One slanted triangle with a corner between the eye and near plane.
  mesh.positions = Float32Array.from([
    -0.7, -0.6, 0, 0.7, -0.6, 1, 0, 0.8, 3.05,
  ]);
  mesh.topology = {
    faceIndices: Uint32Array.from([0, 1, 2]),
    edgeIndices: new Uint32Array(),
    edgeAssignments: new Uint8Array(),
    textureDim: 2,
  };
  mesh.spatial = {
    ranges: [
      { faceIndexStart: 0, faceIndexCount: 3, edgeStart: 0, edgeCount: 0 },
    ],
    planes: [
      {
        normal: [0, 0, 1],
        origin: [0, 0, 0],
        faces: [0],
        groups: [0],
        orders: [],
        witnesses: [],
      },
    ],
    triangleFaces: [0],
    edgeFaces: [],
  };
  it('clips before division and maps a pick back to the original triangle with perspective-correct weights', () => {
    const projection = projectSpatialMesh(mesh, camera);
    expect(projection.projected.triangles).toHaveLength(2);
    expect(
      projection.corners.every(
        (c) => camera.camDist - c.view[2] >= camera.camDist * 0.1 - 1e-7
      )
    ).toBe(true);
    const ids = projection.projected.triangles[0]!;
    const point = ([0, 1] as const).map((axis) =>
      ids.reduce((n, v) => n + projection.projected.positions[v]![axis] / 3, 0)
    ) as [number, number];
    const pick = pickSpatialMesh(mesh, camera, point)!;
    expect(pick.face).toBe(0);
    expect(pick.triangle).toBe(0);
    expect(pick.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const world = [0, 1, 2].map((axis) =>
      pick.weights.reduce((n, w, v) => n + w * mesh.positions[3 * v + axis]!, 0)
    );
    expect(100 + (world[0]! * 70 * 3.2) / (3.2 - world[2]!)).toBeCloseTo(
      point[0],
      7
    );
    expect(100 - (world[1]! * 70 * 3.2) / (3.2 - world[2]!)).toBeCloseTo(
      point[1],
      7
    );
    expect(pick.weights[0]).not.toBeCloseTo(1 / 3, 2);
  });
  it('keeps hidden source triangles before visible fragments for editable captures', () => {
    const scene = spatialPaperScene(mesh, camera, DEFAULT_PAPER_STYLE);
    expect(scene.items.some((i) => i.kind === 'face' && i.hidden)).toBe(true);
    expect(scene.items.some((i) => i.kind === 'face' && !i.hidden)).toBe(true);
    expect(scene.items.findIndex((i) => !i.hidden)).toBeGreaterThan(
      scene.items.reduce((last, item, i) => (item.hidden ? i : last), -1)
    );
  });
});

describe('the rest-pose mesh', () => {
  const face = prepared.source.faces[0]!;
  const middle = (a: number, b: number) =>
    prepared.source.positions[a]!.map(
      (v, k) => (v + prepared.source.positions[b]![k]!) / 2
    );
  const aux = {
    faces: [0],
    points: [...middle(face[0]!, face[1]!), ...middle(face[2]!, face[3]!)],
  };

  for (const lines of [null, aux]) {
    it(`is the spread mesh at zero, vertex for vertex, with no solve (${lines ? 'with' : 'without'} aux lines)`, () => {
      // D16 at the solve's arrival: the spread mesh that replaces this one
      // draws the same paper at amount 0, so nothing on screen moves.
      const rest = spatialRestMesh(model, prepared, lines);
      const zero = spatialMaterialMesh(model, prepared, solution, 0, lines);
      expect(rest.positions).toHaveLength(zero.positions.length);
      // `===`, not a tolerance: 0 · d leaves every coordinate as it was.
      expect([...rest.positions].every((v, i) => v === zero.positions[i])).toBe(true);
      expect(rest.topology).toEqual(zero.topology);
      expect(rest.spatial).toEqual(zero.spatial);
      expect(rest.radius).toBe(zero.radius);
      expect(rest.sheet).toBe(zero.sheet);
      expect(rest.displacement).toBeUndefined();
    });
  }

  it('projects and picks at once, as the spread mesh at zero does', () => {
    const rest = spatialRestMesh(model, prepared);
    const zero = spatialMaterialMesh(model, prepared, solution, 0);
    const a = projectSpatialMesh(rest, camera);
    const b = projectSpatialMesh(zero, camera);
    expect(a.projected.positions).toEqual(b.projected.positions);
    expect(a.projected.visibility).toEqual(b.projected.visibility);
    const ids = a.projected.triangles[0]!;
    const point = ([0, 1] as const).map((axis) =>
      ids.reduce((n, v) => n + a.projected.positions[v]![axis] / 3, 0)
    ) as [number, number];
    expect(pickSpatialMesh(rest, camera, point)).toEqual(
      pickSpatialMesh(zero, camera, point)
    );
  });
});

it('binds auxiliary ink across triangles and marks only its original outline ends for erosion', () => {
  const face = prepared.source.faces[0]!;
  const middle = (a: number, b: number) =>
    prepared.source.positions[a]!.map(
      (v, k) => (v + prepared.source.positions[b]![k]!) / 2
    );
  const aux = {
    faces: [0],
    points: [...middle(face[0]!, face[1]!), ...middle(face[2]!, face[3]!)],
  };
  const rest = spatialMaterialMesh(model, prepared, solution, 0, aux),
    posed = spatialMaterialMesh(model, prepared, solution, 1, aux);
  const start = rest.spatial!.ranges[0]!.edgeStart + face.length;
  const count = rest.spatial!.ranges[0]!.edgeCount - face.length;
  expect(count).toBeGreaterThan(0);
  expect(
    [...rest.topology.auxEnds!.slice(start, start + count)].reduce(
      (bits, n) => bits | n,
      0
    )
  ).toBe(3);
  for (let e = start; e < start + count - 1; e++) {
    const b = rest.topology.edgeIndices[2 * e + 1]!,
      a = rest.topology.edgeIndices[2 * (e + 1)]!;
    for (let k = 0; k < 3; k++)
      expect(posed.positions[3 * b + k]).toBeCloseTo(
        posed.positions[3 * a + k]!,
        6
      );
  }
});

/** A display layer of the stacks below: `quads` unit squares in a row, joined
 * across flat creases, or one regular polygon of `sides` corners. */
type StackedLayer = { quads: number } | { sides: number };

/** A render model of display layers lying in the plane z = 0, and one cell
 * per stack, naming the first face of each layer it stacks, top first. */
function stackedModel(
  layers: StackedLayer[],
  stacks: number[][]
): OristudioCpFolded3dRenderModel {
  const sheet: [number, number][] = [],
    faces: number[][] = [],
    edges: [number, number][] = [],
    fold_degrees: (number | null)[] = [],
    firstFace: number[] = [];
  const corner = (x: number, y: number) => sheet.push([x, y]) - 1;
  const crease = (a: number, b: number, degrees: number | null) => {
    edges.push([a, b]);
    fold_degrees.push(degrees);
  };
  for (const layer of layers) {
    firstFace.push(faces.length);
    if ('quads' in layer) {
      const row = (y: number) =>
        Array.from({ length: layer.quads + 1 }, (_, x) => corner(x, y));
      const bottom = row(0),
        top = row(1);
      for (let i = 0; i < layer.quads; i++) {
        faces.push([bottom[i]!, bottom[i + 1]!, top[i + 1]!, top[i]!]);
        crease(bottom[i]!, bottom[i + 1]!, null);
        crease(top[i + 1]!, top[i]!, null);
      }
      for (let i = 0; i <= layer.quads; i++)
        crease(bottom[i]!, top[i]!, i > 0 && i < layer.quads ? 0 : null);
    } else {
      const ring = Array.from({ length: layer.sides }, (_, i) => {
        const angle = (2 * Math.PI * i) / layer.sides;
        return corner(Math.cos(angle), Math.sin(angle));
      });
      faces.push(ring);
      ring.forEach((a, i) => crease(a, ring[(i + 1) % ring.length]!, null));
    }
  }
  const cell_attr: number[] = [],
    cell_stack: number[] = [];
  stacks.forEach((stack, c) => {
    cell_attr.push(0, 3 * c, 3, cell_stack.length, stack.length, 0, 0);
    cell_stack.push(...stack.map((layer) => firstFace[layer]!));
  });
  const xs = sheet.map(([x]) => x);
  return {
    schema_version: model.schema_version,
    material: {
      version: 1,
      sheet,
      positions: sheet.map(([x, y]) => [x, y, 0]),
      faces,
      edges,
      fold_degrees,
    },
    span: Math.max(...xs) - Math.min(...xs),
    face_count: faces.length,
    plane_count: 1,
    cell_count: stacks.length,
    edge_count: 0,
    ring_points: [],
    face_attr: faces.flatMap(() => [0, 0, 0, 0]),
    face_normals: [],
    plane_frames: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    cell_points: stacks.flatMap(() => [0, 0, 0, 0.5, 0, 0, 0, 0.5, 0]),
    cell_attr,
    cell_stack,
    edge_points: [],
    edge_attr: [],
    edge_fold_degrees: [],
    undetermined_cells: 0,
  };
}

/** Two display layers of `quads` unit squares each, joined across flat
 * creases, in the plane z = 0, whose faces alternate in face order (one of
 * the first, one of the second, ...), and one cell putting the second over
 * the first. */
function alternatingStrips(quads: number): OristudioCpFolded3dRenderModel {
  const base = stackedModel([{ quads: 1 }, { quads: 1 }], [[1, 0]]);
  const sheet: [number, number][] = [];
  const corner = (x: number, y: number) => sheet.push([x, y]) - 1;
  const strip = (y: number) => {
    const bottom = Array.from({ length: quads + 1 }, (_, x) => corner(x, y)),
      top = Array.from({ length: quads + 1 }, (_, x) => corner(x, y + 1));
    return Array.from({ length: quads }, (_, i) => [bottom[i]!, bottom[i + 1]!, top[i + 1]!, top[i]!]);
  };
  const [a, b] = [strip(0), strip(2)];
  const faces = a.flatMap((quad, i) => [quad, b[i]!]);
  const edges: [number, number][] = [],
    fold_degrees: (number | null)[] = [];
  for (const s of [a, b]) {
    s.forEach(([p, q, r, t], i) => {
      edges.push([p!, q!], [r!, t!]);
      fold_degrees.push(null, null);
      edges.push([p!, t!]);
      fold_degrees.push(i === 0 ? null : 0);
    });
    const [, q, r] = s.at(-1)!;
    edges.push([q!, r!]);
    fold_degrees.push(null);
  }
  return {
    ...base,
    material: {
      version: 1,
      sheet,
      positions: sheet.map(([x, y]) => [x, y, 0]),
      faces,
      edges,
      fold_degrees,
    },
    span: quads,
    face_count: faces.length,
    face_attr: faces.flatMap(() => [0, 0, 0, 0]),
    // The second strip's first face over the first strip's.
    cell_stack: [1, 0],
  };
}

/**
 * Three display layers in the plane z = 0: A, a strip of `q` unit squares;
 * B, a strip of `p` triangles (p ≥ q); and C, one regular polygon of `t`
 * triangles. B lies over A and C over B (one cell each), and A and C share
 * no cell. Faces are numbered A0, B0, A1, B1, …, then B's others, then C:
 * A's creases come in q runs, each masked by its own blockers, B, since
 * those (rank 1 of 3) are not the top of the stack; B's in q runs whose
 * blockers, C, are, so they test one rank field. Also the plane the material
 * builds, and each face's triangles, for counting it without the material.
 */
function chainedStrips(q: number, p: number, t: number) {
  const sheet: [number, number][] = [];
  const corner = (x: number, y: number) => sheet.push([x, y]) - 1;
  const edges: [number, number][] = [],
    fold_degrees: (number | null)[] = [];
  const crease = (a: number, b: number, degrees: number | null) => {
    edges.push([a, b]);
    fold_degrees.push(degrees);
  };
  const bottom = Array.from({ length: q + 1 }, (_, x) => corner(x, 0)),
    top = Array.from({ length: q + 1 }, (_, x) => corner(x, 1));
  const a = Array.from({ length: q }, (_, i) => {
    crease(bottom[i]!, bottom[i + 1]!, null);
    crease(top[i + 1]!, top[i]!, null);
    return [bottom[i]!, bottom[i + 1]!, top[i + 1]!, top[i]!];
  });
  for (let i = 0; i <= q; i++) crease(bottom[i]!, top[i]!, i > 0 && i < q ? 0 : null);
  // B's triangles alternate up and down, each one's third side shared with the next.
  const half = Math.ceil(p / 2) + 1;
  const low = Array.from({ length: half }, (_, x) => corner(x, 2)),
    high = Array.from({ length: half }, (_, x) => corner(x, 3));
  const b = Array.from({ length: p }, (_, j) => {
    const k = j >> 1;
    // Each triangle writes its outer side and the one it shares with the next.
    const next = j < p - 1 ? 0 : null;
    if (j % 2 === 0) {
      if (j === 0) crease(high[0]!, low[0]!, null);
      crease(low[k]!, low[k + 1]!, null);
      crease(low[k + 1]!, high[k]!, next);
      return [low[k]!, low[k + 1]!, high[k]!];
    }
    crease(high[k + 1]!, high[k]!, null);
    crease(low[k + 1]!, high[k + 1]!, next);
    return [low[k + 1]!, high[k + 1]!, high[k]!];
  });
  const c = Array.from({ length: t + 2 }, (_, i) =>
    corner(0.5 * Math.cos((2 * Math.PI * i) / (t + 2)), 6 + 0.5 * Math.sin((2 * Math.PI * i) / (t + 2)))
  );
  c.forEach((v, i) => crease(v, c[(i + 1) % c.length]!, null));
  const faces = [...a.flatMap((quad, i) => [quad, b[i]!]), ...b.slice(q), c];
  const [a0, b0, c0] = [0, 1, faces.length - 1];
  const base = stackedModel([{ sides: 3 }, { sides: 3 }], [[1, 0], [1, 0]]);
  const model: OristudioCpFolded3dRenderModel = {
    ...base,
    material: { version: 1, sheet, positions: sheet.map(([x, y]) => [x, y, 0]), faces, edges, fold_degrees },
    span: Math.max(q, half),
    face_count: faces.length,
    face_attr: faces.flatMap(() => [0, 0, 0, 0]),
    // Top first: B over A, then C over B.
    cell_stack: [b0, a0, c0, b0],
  };
  const layerOf = (f: number) => (f === c0 ? c0 : f < 2 * q ? (f % 2 === 0 ? a0 : b0) : b0);
  const plane: SpatialPlane = {
    normal: [0, 0, 1],
    origin: [0, 0, 0],
    faces: faces.map((_, f) => f),
    groups: faces.map((_, f) => layerOf(f)),
    orders: [
      [a0, b0],
      [b0, c0],
    ],
    witnesses: [],
  };
  const triangleFaces = faces.flatMap((ring, f) => Array<number>(ring.length - 2).fill(f));
  return { model, faces, plane, triangleFaces };
}

describe('the spatial draw budget', () => {
  it('counts distinct pairs of display layers: admits 50,000 and refuses the 50,001st', () => {
    // 316 lone triangles in one cell (49,770 pairs), and lone triangles each
    // over the first one in a cell of its own.
    const model = (extra: number) =>
      stackedModel(
        Array.from({ length: 316 + extra }, () => ({ sides: 3 })),
        [
          Array.from({ length: 316 }, (_, l) => l),
          ...Array.from({ length: extra }, (_, i) => [316 + i, 0]),
        ]
      );
    const admitted = prepareSpatialMaterial(model(230));
    expect(
      spatialDrawWork(admitted.source.faces, admitted.planes, admitted.input.triangle_faces).relations
    ).toBe(50_000);
    expect(() => prepareSpatialMaterial(model(231))).toThrow('Spatial draw budget');
  });

  it('counts the mask triangles a frame draws: admits 2,000,000 and refuses 2,000,001', () => {
    // On the front, the fill masks A with B's p triangles and B with C's t;
    // A's q runs mask with B's p each; B's runs load one rank field, A, B
    // and C's 2q + p + t triangles, fewer than their own masks' qt. The back
    // costs far less. So p (q + 2) + 2q + 2t.
    const count = (q: number, p: number, t: number) => p * (q + 2) + 2 * q + 2 * t;
    const admitted = chainedStrips(999, 1_994, 1_004);
    expect(count(999, 1_994, 1_004)).toBe(2_000_000);
    const prepared = prepareSpatialMaterial(admitted.model);
    expect(
      spatialDrawWork(prepared.source.faces, prepared.planes, prepared.input.triangle_faces)
    ).toEqual({ relations: 2, draws: 2_000_000 });
    // The plane as the material builds it, which the refused model never gets to.
    expect(spatialDrawWork(admitted.faces, [admitted.plane], admitted.triangleFaces).draws).toBe(2_000_000);
    const refused = chainedStrips(999, 1_995, 504);
    expect(spatialDrawWork(refused.faces, [refused.plane], refused.triangleFaces).draws).toBe(2_000_001);
    expect(() => prepareSpatialMaterial(refused.model)).toThrow('Spatial draw budget');
  });

  it('masks a strip whose faces alternate with the layer over it by one field load', () => {
    // Each of one strip's q faces is a run of creases of its own, which its
    // own blockers (the other strip's 2q triangles) masked at 2q² + 2q a
    // frame; all of them test one rank field instead, both strips' 4q
    // triangles, and the fill masks each strip once: 6q on either side.
    for (const q of [999, 1_000, 2_000]) {
      const prepared = prepareSpatialMaterial(alternatingStrips(q));
      expect(
        spatialDrawWork(prepared.source.faces, prepared.planes, prepared.input.triangle_faces)
      ).toEqual({ relations: 1, draws: 6 * q });
    }
  });
});

describe('the spatial order budget', () => {
  it('counts a pair once however many cells repeat it', () => {
    // Ten lone triangles stacked in 5,600 cells: 252,000 pairs written, 45 distinct.
    const layers = Array.from({ length: 10 }, () => ({ sides: 3 }));
    const stack = layers.map((_, l) => 9 - l);
    const { planes } = prepareSpatialMaterial(
      stackedModel(layers, Array.from({ length: 5_600 }, () => stack))
    );
    expect(planes[0]!.orders).toHaveLength(45);
    expect(new Set(planes[0]!.orders.map(([lo, hi]) => `${lo}:${hi}`)).size).toBe(45);
    // In the order the cells first write them: the top over each face below it, ...
    expect(planes[0]!.orders.slice(0, 2)).toEqual([
      [8, 9],
      [7, 9],
    ]);
  });

  it('keeps both ways of a pair that two cells stack opposed: a known cycle', () => {
    // Cells stack (top first) 1 over 0, 0 over 1, and 1 over 0 again.
    const { planes } = prepareSpatialMaterial(
      stackedModel([{ sides: 3 }, { sides: 3 }], [[1, 0], [0, 1], [1, 0]])
    );
    expect(planes[0]!.orders).toEqual([
      [0, 1],
      [1, 0],
    ]);
    expect(spatialLayers(2, planes).planes[0]!.cyclic).toBe(true);
  });

  it('passes on every pair of another plane’s faces, for the mask to refuse', () => {
    // Faces 0 and 1 on plane 0, which its cell stacks; face 2 on plane 1,
    // whose cell stacks plane 0's faces again.
    const base = stackedModel([{ sides: 3 }, { sides: 3 }, { sides: 3 }], [[1, 0], [1, 0]]);
    const twoPlanes = (cells: number): OristudioCpFolded3dRenderModel => ({
      ...base,
      plane_count: 2,
      plane_frames: [...base.plane_frames, ...base.plane_frames],
      face_attr: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      cell_count: cells,
      cell_attr: base.cell_attr.slice(7 * (2 - cells)).map((v, i) => (i === 7 * (cells - 1) ? 1 : v)),
    });
    // The other plane's cell alone, and after the same pair on its own plane.
    expect(() => prepareSpatialMaterial(twoPlanes(1))).toThrow('Order crosses source planes');
    expect(() => prepareSpatialMaterial(twoPlanes(2))).toThrow('Order crosses source planes');
  });

  it('refuses the 250,001st distinct pair', () => {
    // 707 lone triangles stacked write 249,571 pairs, and each further
    // triangle over the first in a cell of its own one more.
    const model = (extra: number) =>
      stackedModel(
        Array.from({ length: 707 + extra }, () => ({ sides: 3 })),
        [
          Array.from({ length: 707 }, (_, l) => l),
          ...Array.from({ length: extra }, (_, i) => [707 + i, 0]),
        ]
      );
    // 250,000 pass the order budget, to be refused by the draw budget's
    // 50,000 pairs of layers; 250,001 do not.
    expect(() => prepareSpatialMaterial(model(429))).toThrow('Spatial draw budget');
    expect(() => prepareSpatialMaterial(model(430))).toThrow('Spatial order budget');
  });

  it('bounds the pairs the cell loop visits, repeats included, at 8,000,000', () => {
    // A hundred lone triangles stacked in each of 1,616 cells, 4,950 visits
    // each (7,999,200), and cells repeating one of their pairs, one each.
    const layers = Array.from({ length: 100 }, () => ({ sides: 3 }));
    const stack = layers.map((_, l) => l);
    const model = (repeats: number) =>
      stackedModel(layers, [
        ...Array.from({ length: 1_616 }, () => stack),
        ...Array.from({ length: repeats }, () => [0, 1]),
      ]);
    expect(() => prepareSpatialMaterial(model(800))).not.toThrow();
    expect(() => prepareSpatialMaterial(model(801))).toThrow('Spatial order budget');
  });
});

import earcut from 'earcut';
import {
  spatialVisibility,
  faceLineSegments,
  type Point,
  type Point3,
  type Triangle,
  type SpatialPlane,
  type SpreadInput,
} from '@oristudio/layer-spread';
import {
  EDGE_CODE,
  EDGE_BOUNDARY_A,
  EDGE_BOUNDARY_B,
} from '@treemaker/origami-simulator';
import type {
  OristudioCpFolded3dRenderModel,
  OristudioCpFolded3dAuxLines,
} from '../engine/oristudioCpTypes';
import { triangulateSpreadFace } from './triangulateSpreadFace';
import {
  toSimBasis,
  type Folded3dMesh,
  type Folded3dRange,
} from './folded3dMesh';
import { modelCentroid, modelRadius } from './folded3dModelReader';
import { clampSpatialSpreadAmount } from './spatialSpreadAmount';
import { spatialDrawWork } from './spatialDrawWork';

export interface SpatialSpreadInput {
  positions: Point3[];
  faces: number[][];
  triangles: Triangle[];
  triangle_faces: number[];
  groups: number[];
  cells: { ring: Point3[]; faces: number[]; normal: Point3 }[];
}
export interface SpatialSpreadSolution {
  version: 'spatial-vector-v1';
  displacements: Point3[];
  constraint_residual: number;
  mean_gap: number;
  max_order_violation: number;
  status: string;
  /** How many places apart two layers may lie and still be kept from crossing
   * directly: 8, or 1 on a model too large for that. A hand-built solution has none. */
  reach?: number;
}
export interface SpatialMeshOrder {
  planes: SpatialPlane[];
  ranges: Folded3dRange[];
  triangleFaces: number[];
  edgeFaces: number[];
}
export interface SpatialMaterial {
  input: SpatialSpreadInput;
  source: NonNullable<OristudioCpFolded3dRenderModel['material']>;
  planes: SpatialPlane[];
  scale: number;
  center: Point3;
}

const key = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
const dot = (a: number[], b: number[]) =>
  a.reduce((s, x, i) => s + x * b[i]!, 0);

/**
 * Distinct ordered pairs of faces the cell stacks write (`plane.orders`, each
 * pair once, in the order the cells first write it): 250,000. The mask holds
 * a pair of display layers once however many cells repeat it, and nothing
 * else reads the pairs, so a repeat is no work after the first; a deep stack
 * of one-face layers writes each pair in every cell it spans (the worst
 * campaign state: 1,485,833 written, 6,487 distinct).
 */
const SPATIAL_ORDER_PAIRS = 250_000;
/**
 * Pairs the cell loop may visit, repeats included: what bounds the loop now
 * that repeats are not counted against {@link SPATIAL_ORDER_PAIRS}. Each
 * visit is a bit test, so the most the loop does is under 100 ms in Node
 * (8 million visits measured at 76 ms); the worst campaign state visits
 * 1,485,833.
 */
const SPATIAL_ORDER_VISITS = 8_000_000;
/**
 * The draw budget, in the units the GPU plans work in (`spatialDrawWork`):
 * distinct pairs of display layers, 50,000, which the plans' cycle check and
 * grouping walk; and the mask triangles one frame draws, 2,000,000, the
 * per-frame triangle work this budget has always stood for: the fill's masks,
 * a display layer at a time, and the ink's, each run of creases masked by its
 * owner's blockers or by a window's one load of a rank field. Before the
 * plans worked a display layer at a time, both counted face by face — every
 * face's blockers, and each one's triangles — because every face masked with
 * its own blockers; a precreased stack at the face cap then counted
 * 2.9M–3.7M relations and 5.7M–7.5M draws. A layer at a time with its
 * creases masked run by run, the face-cap states counted 0.91M–1.02M draws,
 * and an 8-layer stack numbered a face at a time 14.7M. With rank fields
 * that stack counts 36,864 however it is numbered; the face-cap states,
 * whose faces switch between two or three planes in face order (each switch
 * ends a field's window), count 0.78M–0.91M.
 */
const SPATIAL_RELATIONS = 50_000;
const SPATIAL_DRAWS = 2_000_000;

/** One immutable material source per kernel ordering solution. */
export function prepareSpatialMaterial(
  model: OristudioCpFolded3dRenderModel
): SpatialMaterial {
  const source = model.material;
  if (!source || source.version !== 1 || model.undetermined_cells)
    throw new Error('A determined material source is required');
  const { faces, positions } = source;
  if (
    faces.length !== model.face_count ||
    positions.length !== source.sheet.length ||
    positions.length > 10_000 ||
    model.face_count > 5_000
  )
    throw new Error('Spatial material budget or schema');
  if (
    positions.flat().some((v) => !Number.isFinite(v)) ||
    faces.some(
      (f) =>
        f.length < 3 ||
        f.some((v) => !Number.isInteger(v) || v < 0 || v >= positions.length)
    )
  )
    throw new Error('Invalid material identity');
  const min: Point3 = [Infinity, Infinity, Infinity],
    max: Point3 = [-Infinity, -Infinity, -Infinity];
  for (const p of positions)
    p.forEach((v, i) => {
      min[i] = Math.min(min[i]!, v);
      max[i] = Math.max(max[i]!, v);
    });
  const center = min.map((v, i) => (v + max[i]!) / 2) as Point3;
  const scale = Math.max(...max.map((v, i) => v - min[i]!)) / 2;
  if (!(scale > 0)) throw new Error('Empty spatial material');
  const normalized = positions.map(
    (p) => p.map((v, i) => (v - center[i]!) / scale) as Point3
  );
  const triangles: Triangle[] = [],
    triangle_faces: number[] = [];
  const sheetScale = Math.max(model.span, 1e-12);
  const sheet = source.sheet.map((p) => p.map((v) => v / sheetScale) as Point);
  faces.forEach((ids, f) => {
    for (const t of triangulateSpreadFace(ids, sheet)) {
      triangles.push(t);
      triangle_faces.push(f);
    }
  });
  const incidence = new Map<string, number[]>();
  faces.forEach((ring, f) =>
    ring.forEach((a, i) => {
      const k = key(a, ring[(i + 1) % ring.length]!);
      incidence.set(k, [...(incidence.get(k) ?? []), f]);
    })
  );
  const parent = faces.map((_, f) => f);
  const find = (f: number): number => {
    while (parent[f] !== f) f = parent[f]!;
    return f;
  };
  source.edges.forEach(([a, b], e) => {
    const fs = incidence.get(key(a, b));
    if (
      fs?.length === 2 &&
      source.fold_degrees[e] != null &&
      Math.abs(source.fold_degrees[e]!) < 1e-7 &&
      model.face_attr[4 * fs[0]!] === model.face_attr[4 * fs[1]!]
    )
      parent[find(fs[1]!)] = find(fs[0]!);
  });
  const groups = faces.map((_, f) => find(f));
  const planes: SpatialPlane[] = Array.from(
    { length: model.plane_count },
    (_, p) => {
      const frame = model.plane_frames.slice(12 * p, 12 * p + 12);
      const fs = faces.flatMap((_, f) =>
        model.face_attr[4 * f] === p ? [f] : []
      );
      return {
        normal: frame.slice(0, 3) as Point3,
        origin: frame.slice(3, 6) as Point3,
        faces: fs,
        groups: fs.map((f) => groups[f]!),
        orders: [],
        witnesses: [],
      };
    }
  );
  const cells: SpatialSpreadInput['cells'] = [];
  const faceCount = faces.length;
  const written = new Uint32Array(Math.ceil((faceCount * faceCount) / 32));
  const onPlane = (f: number, p: number) =>
    Number.isInteger(f) && f >= 0 && f < faceCount && model.face_attr[4 * f] === p;
  let pairs = 0,
    visits = 0;
  for (let c = 0; c < model.cell_count; c++) {
    const [p, start, count, stackStart, stackCount, unknown] =
      model.cell_attr.slice(7 * c, 7 * c + 6) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
    if (unknown) throw new Error('Unknown spatial stack');
    const stack = model.cell_stack.slice(stackStart, stackStart + stackCount);
    const plane = planes[p]!;
    if (stack.length > 1) {
      plane.witnesses.push({ cell: c, stack });
      visits += (stack.length * (stack.length - 1)) / 2;
      if (visits > SPATIAL_ORDER_VISITS) throw new Error('Spatial order budget');
      for (let i = 0; i < stack.length; i++)
        for (let j = i + 1; j < stack.length; j++) {
          const lo = stack[j]!,
            hi = stack[i]!;
          // A pair of the cell's own plane's faces is written once; anything
          // else (a face that is not one, or is another plane's) is passed
          // on every time, for `spatialVisibility` to refuse as it always has.
          if (onPlane(lo, p) && onPlane(hi, p)) {
            const bit = lo * faceCount + hi;
            if (written[bit >>> 5]! & (1 << (bit & 31))) continue;
            written[bit >>> 5]! |= 1 << (bit & 31);
          }
          if (++pairs > SPATIAL_ORDER_PAIRS)
            throw new Error('Spatial order budget');
          plane.orders.push([lo, hi]);
        }
    }
    const frame = model.plane_frames.slice(12 * p, 12 * p + 12);
    const ring = Array.from(
      { length: count },
      (_, i) =>
        model.cell_points
          .slice(3 * (start + i), 3 * (start + i + 1))
          .map((v, a) => (v - center[a]!) / scale) as Point3
    );
    const xy = ring.flatMap((v) => [
      dot(v, frame.slice(6, 9)),
      dot(v, frame.slice(9, 12)),
    ]);
    const tris = earcut(xy);
    for (let i = 0; i < tris.length; i += 3)
      cells.push({
        ring: tris.slice(i, i + 3).map((v) => ring[v]!),
        faces: stack,
        normal: plane.normal,
      });
  }
  // The mask's own budget first, then the most one frame of the GPU plans
  // draws, both before a window can load the mesh.
  spatialVisibility(faces.length, planes, [0, 0, 0]);
  const { relations, draws } = spatialDrawWork(faces, planes, triangle_faces);
  if (relations > SPATIAL_RELATIONS || draws > SPATIAL_DRAWS)
    throw new Error('Spatial draw budget');
  return {
    source,
    planes,
    scale,
    center,
    input: {
      positions: normalized,
      faces,
      triangles,
      triangle_faces,
      groups,
      cells,
    },
  };
}

/**
 * Each material vertex where the spread's field, drawn `amount` times over,
 * puts it, in the render model's own coordinates: what the window draws and
 * the OBJ export writes. `amount` is the drawn one (`spatialDrawAmount`) — a
 * version 2 spread's Amount times its solve's gain — so it is not held to the
 * stored Amount's range.
 */
export function posedMaterialPositions(
  prepared: SpatialMaterial,
  solution: SpatialSpreadSolution,
  amount: number
): Point3[] {
  const { source, scale } = prepared;
  return source.positions.map(
    (p, v) =>
      p.map(
        (x, a) => x + amount * scale * solution.displacements[v]![a]!
      ) as Point3
  );
}

/** All material, including buried paper. No cell/skin vertices become unknowns.
 * Auxiliary ink is split at material triangles and bound barycentrically. */
export function spatialMaterialMesh(
  model: OristudioCpFolded3dRenderModel,
  prepared: SpatialMaterial,
  solution: SpatialSpreadSolution,
  amount: number,
  aux?: OristudioCpFolded3dAuxLines | null
): Folded3dMesh {
  return materialMesh(
    model,
    prepared,
    posedMaterialPositions(prepared, solution, clampSpatialSpreadAmount(amount)),
    aux
  );
}

/**
 * The same mesh with the paper at rest — spread 0 — which needs no spread
 * solve: what a 3D state draws, picks and projects from its first frame, with
 * no worker round trip in front of it. The vertices, faces, creases and order
 * are the ones {@link spatialMaterialMesh} builds at amount 0, so when the
 * solve lands and the spread mesh (the same positions plus a displacement,
 * D17) replaces this one, nothing on screen moves. It carries no
 * displacement; a spread uniform on it has nothing to move.
 */
export function spatialRestMesh(
  model: OristudioCpFolded3dRenderModel,
  prepared: SpatialMaterial,
  aux?: OristudioCpFolded3dAuxLines | null
): Folded3dMesh {
  return materialMesh(model, prepared, prepared.source.positions, aux);
}

function materialMesh(
  model: OristudioCpFolded3dRenderModel,
  prepared: SpatialMaterial,
  material: readonly (readonly number[])[],
  aux?: OristudioCpFolded3dAuxLines | null
): Folded3dMesh {
  const { source, input } = prepared;
  const center = modelCentroid(model);
  const posed = material.map(
    (p) => p.map((x, a) => x - center[a]!) as Point3
  );
  const positions: number[] = posed.flatMap((p) => toSimBasis(p));
  const faceIndices: number[] = [],
    edgeIndices: number[] = [],
    assignments: number[] = [],
    auxEnds: number[] = [];
  const ranges: Folded3dRange[] = [],
    triangleFaces: number[] = [],
    edgeFaces: number[] = [];
  const edgeMap = new Map(source.edges.map((e, i) => [key(...e), i]));
  // Each face's triangles and aux pieces in their order, and each plane's
  // material in its own frame, found once rather than once per face.
  const trianglesOf = source.faces.map(() => [] as number[]);
  input.triangle_faces.forEach((f, t) => trianglesOf[f]!.push(t));
  const linesOf = source.faces.map(() => [] as number[]);
  aux?.faces.forEach((f, line) => linesOf[f]?.push(line));
  const planeXy = new Map<number, Point[]>();
  /** The material in `face`'s plane frame, and the face's own triangles in
   * their order: all of the binding `faceLineSegments` and `faceWeights`
   * read for that face, which skip every other face's triangles. */
  const faceBinding = (face: number) => {
    const plane = model.face_attr[4 * face]!;
    let xy = planeXy.get(plane);
    if (!xy) {
      const frame = model.plane_frames.slice(12 * plane, 12 * plane + 12);
      xy = source.positions.map(
        (p) => [dot(p, frame.slice(6, 9)), dot(p, frame.slice(9, 12))] as Point
      );
      planeXy.set(plane, xy);
    }
    const own = trianglesOf[face]!;
    return {
      xy,
      binding: {
        xy,
        triangles: own.map((t) => input.triangles[t]!),
        triangleFaces: own.map(() => face),
      } as SpreadInput,
    };
  };
  const addEdge = (
    a: number,
    b: number,
    assignment: number,
    face: number,
    ends = 0
  ) => {
    edgeIndices.push(a, b);
    assignments.push(assignment);
    auxEnds.push(ends);
    edgeFaces.push(face);
  };
  source.faces.forEach((ring, face) => {
    const faceIndexStart = faceIndices.length,
      edgeStart = assignments.length;
    for (const t of trianglesOf[face]!) {
      const ids = input.triangles[t]!;
      // Material rings are CCW about the paper front. The simulator view is a
      // reflection, so reverse once, just as the legacy cell mesh does.
      faceIndices.push(ids[0], ids[2], ids[1]);
      triangleFaces.push(face);
    }
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!,
        edge = edgeMap.get(key(a, b));
      if (edge === undefined) throw new Error('Missing material crease');
      const angle = source.fold_degrees[edge];
      addEdge(
        a,
        b,
        angle == null
          ? EDGE_CODE.border
          : angle < 0
            ? EDGE_CODE.mountain
            : angle > 0
              ? EDGE_CODE.valley
              : EDGE_CODE.aux,
        face
      );
    });
    if (aux && linesOf[face]!.length) {
      const plane = model.face_attr[4 * face]!,
        frame = model.plane_frames.slice(12 * plane, 12 * plane + 12);
      const { xy, binding } = faceBinding(face);
      for (const line of linesOf[face]!) {
        const ends = [0, 1].map((k) => {
          const p = aux.points.slice(6 * line + 3 * k, 6 * line + 3 * k + 3);
          return [
            dot(p, frame.slice(6, 9)),
            dot(p, frame.slice(9, 12)),
          ] as Point;
        });
        for (const segment of faceLineSegments(
          binding,
          face,
          ends[0]!,
          ends[1]!
        )) {
          const a = positions.length / 3;
          for (const weights of [segment.wa, segment.wb])
            positions.push(
              ...toSimBasis(
                [0, 1, 2].map((axis) =>
                  weights.reduce(
                    (sum, w, k) => sum + w * posed[segment.ids[k]!]![axis]!,
                    0
                  )
                ) as Point3
              )
            );
          const onOutline = (point: Point) =>
            ring.some((u, i) => {
              const v = ring[(i + 1) % ring.length]!,
                edge = edgeMap.get(key(u, v));
              if (edge === undefined || source.fold_degrees[edge] === 0)
                return false;
              const start = xy[u]!,
                end = xy[v]!,
                dx = end[0] - start[0],
                dy = end[1] - start[1];
              const length2 = dx * dx + dy * dy;
              if (!length2) return false;
              const t =
                ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) /
                length2;
              return (
                t >= -1e-8 &&
                t <= 1 + 1e-8 &&
                Math.hypot(
                  point[0] - start[0] - t * dx,
                  point[1] - start[1] - t * dy
                ) <=
                  model.span * 1e-8
              );
            });
          addEdge(
            a,
            a + 1,
            EDGE_CODE.aux,
            face,
            (segment.lo === 0 && onOutline(ends[0]!) ? EDGE_BOUNDARY_A : 0) |
              (segment.hi === 1 && onOutline(ends[1]!) ? EDGE_BOUNDARY_B : 0)
          );
        }
      }
    }
    ranges.push({
      faceIndexStart,
      faceIndexCount: faceIndices.length - faceIndexStart,
      edgeStart,
      edgeCount: assignments.length - edgeStart,
    });
  });
  const planes = prepared.planes.map((p) => ({
    ...p,
    normal: toSimBasis(p.normal),
    origin: toSimBasis(p.origin.map((v, i) => v - center[i]!) as Point3),
  }));
  return {
    positions: Float32Array.from(positions),
    topology: {
      faceIndices: Uint32Array.from(faceIndices),
      edgeIndices: Uint32Array.from(edgeIndices),
      edgeAssignments: Uint8Array.from(assignments),
      auxEnds: Uint8Array.from(auxEnds),
      textureDim: Math.ceil(Math.sqrt(positions.length / 3)),
    },
    center: [0, 0, 0],
    radius: modelRadius(model),
    sheet: model.span,
    maxStackDepth: input.cells.reduce(
      (depth, c) => Math.max(depth, c.faces.length),
      1
    ),
    slots: {
      count: 0,
      cell: new Int32Array(),
      face: new Int32Array(),
      depth: new Int32Array(),
      indexStart: new Uint32Array(),
      vertexStart: new Uint32Array(),
    },
    skins: [],
    translucent: {
      faceIndexStart: 0,
      faceIndexCount: faceIndices.length,
      edgeStart: 0,
      edgeCount: assignments.length,
    },
    undetermined: {
      faceIndexStart: 0,
      faceIndexCount: 0,
      edgeStart: 0,
      edgeCount: 0,
    },
    fallbackEdgeCount: 0,
    hinges: {
      partnerPlane: new Int32Array(assignments.length).fill(-1),
      requiredSide: new Int8Array(assignments.length),
    },
    spatial: { planes, ranges, triangleFaces, edgeFaces },
  };
}

import {
  barycentric,
  bounds,
  createLineClipper,
  pickSpread,
  spatialVisibility,
  visibleFragments,
  type Point,
  type Point3,
  type ProjectedSpread,
  type Triangle,
} from '@oristudio/layer-spread';
import {
  toViewSpace,
  projectViewPoint,
  shadeFor,
  shownNormal,
  edgeBoundaryFlags,
  EDGE_BOUNDARY_A,
  EDGE_BOUNDARY_B,
  type CameraUniforms,
  type PaperScene,
  type PaperItem,
  type PaperLineRole,
} from '@treemaker/origami-simulator';
import type { Folded3dMesh } from './folded3dMesh';
import { lightStrength, type PaperStyle } from '../lib/paper/paperStyle';
import { lightVector } from '../lib/paper/paperStyleResolve';
import { intersectInkIntervals, spatialInkOwnership } from './spatialInkOwnership';
import { FOLDED_3D_CREASE_DEPTH_BIAS } from './folded3dWindow';
import { spatialFaceClipSide, type SpatialFaceCuts } from './spatialFaceFills';

interface Corner {
  view: Point3;
  weights: Point3;
}
export interface SpatialProjection {
  projected: ProjectedSpread;
  /** Clipped corners still refer to the original material triangle. */
  corners: Corner[];
  sourceTriangles: number[];
  view: Point3[];
  /**
   * Per projected triangle, whether it lies where its face's cut reaches
   * (`SpatialFaceCuts`): a triangle of a cut face the plane crosses is split
   * there, each piece wholly on one side. Absent when nothing is cut.
   */
  clipped?: boolean[];
}
const mix = (a: Point3, b: Point3, t: number): Point3 =>
  a.map((v, i) => v + t * (b[i]! - v)) as Point3;

/**
 * The part of a convex polygon of corners on one side of a cut: where
 * `sign · side ≥ 0`, `side` given at each corner and affine across it, the
 * crossing taken only where the side strictly changes sign, so a corner on
 * the plane is not doubled.
 */
function sideOfCut(polygon: readonly Corner[], sides: readonly number[], sign: 1 | -1): Corner[] {
  const out: Corner[] = [];
  polygon.forEach((a, i) => {
    const j = (i + 1) % polygon.length;
    const da = sign * sides[i]!;
    const db = sign * sides[j]!;
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const b = polygon[j]!;
      const u = da / (da - db);
      out.push({ view: mix(a.view, b.view, u), weights: mix(a.weights, b.weights, u) });
    }
  });
  return out;
}

/**
 * A triangle's clipped polygon, cut where its face's plane is (`plane`'s
 * side at the material triangle's three corners at rest, `restSides`): the
 * pieces on the plane's positive side marked, as the GPU tints a point
 * where `n·rest + w > 0`. A corner's side is its weights' mix of the three,
 * since a point at rest is its weights' mix of the corners at rest.
 */
function cutPieces(
  polygon: Corner[],
  restSides: Point3 | null
): { polygon: Corner[]; clipped: boolean }[] {
  if (!restSides) return [{ polygon, clipped: false }];
  const sides = polygon.map(
    ({ weights }) =>
      weights[0] * restSides[0] + weights[1] * restSides[1] + weights[2] * restSides[2]
  );
  if (!sides.some((side) => side > 0)) return [{ polygon, clipped: false }];
  if (!sides.some((side) => side < 0)) return [{ polygon, clipped: true }];
  return [
    { polygon: sideOfCut(polygon, sides, -1), clipped: false },
    { polygon: sideOfCut(polygon, sides, 1), clipped: true },
  ];
}

/** What of a mesh a projection reads: its vertices, its triangles and its order. */
export type SpatialMeshPaper = Pick<Folded3dMesh, 'positions' | 'spatial'> & {
  topology: { faceIndices: ArrayLike<number> };
};

/** Homogeneous near/far clipping precedes perspective division. Reciprocal
 * eye distance is affine on screen and orders intersecting planes correctly.
 * With `cuts`, a cut face's triangles are split at its plane at rest
 * ({@link SpatialProjection.clipped}). */
export function projectSpatialMesh(
  mesh: SpatialMeshPaper,
  camera: CameraUniforms,
  cuts?: SpatialFaceCuts | null
): SpatialProjection {
  if (!mesh.spatial) throw new Error('Missing spatial visibility');
  const view: Point3[] = Array.from({ length: mesh.positions.length / 3 }, (_, v) =>
    toViewSpace(
      mesh.positions[3 * v]!,
      mesh.positions[3 * v + 1]!,
      mesh.positions[3 * v + 2]!,
      camera
    )
  );
  const corners: Corner[] = [],
    positions: Point3[] = [],
    triangles: Triangle[] = [],
    sourceTriangles: number[] = [],
    triangleFaces: number[] = [];
  const clipped: boolean[] | undefined = cuts?.planes.some(Boolean) ? [] : undefined;
  const near = camera.camDist * 0.1,
    far = camera.camDist + 2 * camera.depthRange;
  for (let t = 0; t < mesh.topology.faceIndices.length / 3; t++) {
    let polygon: Corner[] = [0, 1, 2].map((k) => ({
      view: view[mesh.topology.faceIndices[3 * t + k]!]!,
      weights: [0, 1, 2].map((i) => (i === k ? 1 : 0)) as Point3,
    }));
    for (const signed of [
      (p: Point3) => camera.camDist - p[2] - near,
      (p: Point3) => far - camera.camDist + p[2],
    ]) {
      const out: Corner[] = [];
      polygon.forEach((a, i) => {
        const b = polygon[(i + 1) % polygon.length]!,
          da = signed(a.view),
          db = signed(b.view);
        if (da >= 0) out.push(a);
        if (da >= 0 !== db >= 0) {
          const u = da / (da - db);
          out.push({
            view: mix(a.view, b.view, u),
            weights: mix(a.weights, b.weights, u),
          });
        }
      });
      polygon = out;
    }
    const face = mesh.spatial.triangleFaces[t]!;
    const plane = clipped && cuts ? cuts.planes[face] : undefined;
    const restSides =
      plane && cuts
        ? ([0, 1, 2].map((k) => {
            const v = mesh.topology.faceIndices[3 * t + k]!;
            return spatialFaceClipSide(
              plane,
              cuts.rest[3 * v]!,
              cuts.rest[3 * v + 1]!,
              cuts.rest[3 * v + 2]!
            );
          }) as Point3)
        : null;
    for (const piece of cutPieces(polygon, restSides)) {
      const start = corners.length;
      for (const c of piece.polygon) {
        corners.push(c);
        positions.push([...projectViewPoint(c.view, camera), 1 / (camera.camDist - c.view[2])]);
      }
      for (let k = 1; k + 1 < piece.polygon.length; k++) {
        triangles.push([start, start + k, start + k + 1]);
        sourceTriangles.push(t);
        triangleFaces.push(face);
        clipped?.push(piece.clipped);
      }
    }
  }
  const eye = camera.center.map((v, i) => v + camera.camDist * camera.rotation[6 + i]!) as Point3;
  return {
    projected: {
      positions,
      triangles,
      triangleFaces,
      visibility: spatialVisibility(mesh.spatial.ranges.length, mesh.spatial.planes, eye),
    },
    corners,
    sourceTriangles,
    view,
    ...(clipped ? { clipped } : {}),
  };
}

/** A pick returns perspective-correct weights on the original material triangle. */
export function pickSpatialMesh(mesh: Folded3dMesh, camera: CameraUniforms, point: Point) {
  const projection = projectSpatialMesh(mesh, camera),
    picked = pickSpread(projection.projected, point);
  if (!picked) return null;
  return {
    face: picked.face,
    triangle: projection.sourceTriangles[picked.triangle]!,
    weights: spatialSourceWeights(projection, picked.triangle, picked.weights),
    depth: picked.depth,
  };
}

/**
 * Screen weights on a projected triangle to perspective-correct weights on
 * its material triangle (`sourceTriangles`), through the clipped corners'
 * own weights. The projection's third coordinate is the reciprocal of each
 * corner's homogeneous w, so weighting by it undoes the perspective divide.
 */
export function spatialSourceWeights(
  projection: SpatialProjection,
  triangle: number,
  screen: Readonly<Point3>
): Point3 {
  const ids = projection.projected.triangles[triangle]!;
  const reciprocal = ids.map((v, k) => screen[k]! * projection.projected.positions[v]![2]);
  const sum = reciprocal.reduce((a, b) => a + b, 0);
  return [0, 1, 2].map((axis) =>
    ids.reduce((s, v, k) => s + (reciprocal[k]! / sum) * projection.corners[v]!.weights[axis]!, 0)
  ) as Point3;
}

/**
 * The inverse of {@link spatialSourceWeights}: where weights on the material
 * triangle fall on one of its projected triangles, as screen weights, or null
 * when they lie outside it by more than a pick's tolerance (the part a near
 * or far plane clipped away, or another piece of a clipped triangle).
 */
export function spatialScreenWeights(
  projection: SpatialProjection,
  triangle: number,
  source: Readonly<Point3>
): Point3 | null {
  const ids = projection.projected.triangles[triangle]!;
  const [a, b, c] = ids.map((v) => projection.corners[v]!.weights);
  // Weights sum to one, so two of them place a point in the triangle's plane.
  const local = barycentric([a![1], a![2]], [b![1], b![2]], [c![1], c![2]], [source[1], source[2]]);
  if (!local || Math.min(...local) < -1e-9) return null;
  const homogeneous = ids.map((v, k) => local[k]! / projection.projected.positions[v]![2]);
  const sum = homogeneous.reduce((s, w) => s + w, 0);
  return homogeneous.map((w) => w / sum) as Point3;
}

/**
 * The GPU's crease depth bias ({@link FOLDED_3D_CREASE_DEPTH_BIAS}, in NDC)
 * in the projection's depth unit: a pick's `depth`, the reciprocal eye
 * distance the perspective depth buffer is affine in. Paper less than this
 * nearer than a crease does not hide it, on the GPU or in the vector scene.
 */
export function spatialCreaseDepthBias(camera: CameraUniforms): number {
  const near = camera.camDist * 0.1,
    far = camera.camDist + 2 * camera.depthRange;
  return FOLDED_3D_CREASE_DEPTH_BIAS / ((2 * far * near) / (far - near));
}

/** Matching vector surface, with original hidden material retained for editing.
 * With `cuts`, a cut face's pieces on its plane's side are `clipped`, the
 * pieces a clipped fill tints (`spatialFaceFills.ts`). */
export function spatialPaperScene(
  mesh: Folded3dMesh,
  camera: CameraUniforms,
  style: PaperStyle,
  cuts?: SpatialFaceCuts | null
): PaperScene {
  const projection = projectSpatialMesh(mesh, camera, cuts),
    { projected } = projection;
  const clippedAt = (triangle: number) => (projection.clipped?.[triangle] ? { clipped: true } : {});
  const fragments = visibleFragments(projected);
  const items: PaperItem[] = [];
  const light = lightVector(style.light.azimuth, style.light.elevation);
  const attributes = projected.triangles.map((ids) => {
    const [a, b, c] = ids.map((v) => projection.corners[v]!.view) as [Point3, Point3, Point3];
    const u = b.map((v, i) => v - a[i]!),
      v = c.map((v, i) => v - a[i]!);
    const normal: Point3 = [
      u[1]! * v[2]! - u[2]! * v[1]!,
      u[2]! * v[0]! - u[0]! * v[2]!,
      u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    const [x, y, z] = ids.map((i) => projected.positions[i]!) as [Point3, Point3, Point3];
    // Canvas y is down; GL's front winding is CCW in y-up NDC.
    const front = (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]) < 0;
    return {
      side: front ? ('front' as const) : ('back' as const),
      shade: style.light.enabled
        ? shadeFor(shownNormal(normal, front ? 1 : -1), light, lightStrength(style.light))
        : 1,
    };
  });
  projected.triangles.forEach((ids, t) =>
    items.push({
      kind: 'face',
      face: projected.triangleFaces[t]!,
      ...attributes[t]!,
      rings: [ids.map((v) => projected.positions[v]!.slice(0, 2) as Point)],
      hidden: true,
      ...clippedAt(t),
    })
  );
  for (const f of fragments)
    items.push({
      kind: 'face',
      face: f.face,
      ...attributes[f.triangle]!,
      rings: [f.polygon],
      hidden: false,
      ...clippedAt(f.triangle),
    });
  const clip = createLineClipper(projected);
  const inkOwners = spatialInkOwnership(mesh.spatial!, mesh.topology.edgeIndices);
  const boundary = edgeBoundaryFlags(mesh.topology);
  const roles: PaperLineRole[] = ['edge', 'mountain', 'valley', 'aux'];
  const near = camera.camDist * 0.1,
    far = camera.camDist + 2 * camera.depthRange;
  const bias = spatialCreaseDepthBias(camera);
  for (let e = 0; e < mesh.topology.edgeAssignments.length; e++) {
    const role = roles[mesh.topology.edgeAssignments[e]!];
    if (!role) continue;
    const a = projection.view[mesh.topology.edgeIndices[2 * e]!]!,
      b = projection.view[mesh.topology.edgeIndices[2 * e + 1]!]!;
    // Material displacement bounds keep ordinary cameras outside the model;
    // captures at custom cameras clip ink at exactly the face near/far planes.
    let lo = 0,
      hi = 1;
    for (const signed of [
      (p: Point3) => camera.camDist - p[2] - near,
      (p: Point3) => far - camera.camDist + p[2],
    ]) {
      const da = signed(a),
        db = signed(b);
      if (da < 0 && db < 0) {
        hi = -1;
        break;
      }
      if (da < 0) lo = Math.max(lo, da / (da - db));
      else if (db < 0) hi = Math.min(hi, da / (da - db));
    }
    if (hi < lo) continue;
    const p = mix(a, b, lo),
      q = mix(a, b, hi);
    const pa: Point3 = [...projectViewPoint(p, camera), 1 / (camera.camDist - p[2]) + bias],
      pb: Point3 = [...projectViewPoint(q, camera), 1 / (camera.camDist - q[2]) + bias];
    const face = mesh.spatial!.edgeFaces[e]!;
    const onBoundary: [boolean, boolean] = [
      (boundary[e]! & EDGE_BOUNDARY_A) !== 0,
      (boundary[e]! & EDGE_BOUNDARY_B) !== 0,
    ];
    const whole = {
      a: pa.slice(0, 2) as Point,
      b: pb.slice(0, 2) as Point,
      onBoundary,
    };
    items.push({ kind: 'line', role, face, ...whole, hidden: true });
    const owners = inkOwners[e];
    if (!owners) continue;
    let visible = clip(owners[0]!, pa, pb);
    for (const owner of owners.slice(1))
      visible = intersectInkIntervals(visible, clip(owner, pa, pb));
    for (const [s, t] of visible)
      items.push({
        kind: 'line',
        role,
        face,
        a: mix(pa, pb, s).slice(0, 2) as Point,
        b: mix(pa, pb, t).slice(0, 2) as Point,
        onBoundary,
        whole,
        hidden: false,
      });
  }
  const points = projected.positions;
  const [minX, minY, maxX, maxY] = points.length ? bounds(points) : [0, 0, 0, 0];
  // Editable hidden ink must stay under the visible paper when an export keeps
  // hidden pieces. Interleaving it after fills would paint buried creases on top.
  items.sort((a, b) => Number(b.hidden) - Number(a.hidden));
  return {
    sheet: mesh.sheet * camera.scale,
    bounds: { minX, minY, maxX, maxY },
    items,
  };
}

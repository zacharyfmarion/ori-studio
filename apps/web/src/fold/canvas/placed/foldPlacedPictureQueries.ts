/**
 * What the folded pane's placed map reads of the 3D picture on screen
 * (`implementation-plans/fold-3d-folds.md`, "The 3D paper core", Queries;
 * Phase 2, "Picks on the skins fallback"): the paper drawn under a pixel, where
 * a face's sheet point is drawn, and whether it is the paper seen there. Two
 * pictures answer it:
 *
 * - **the material mesh**, through the core's screen index
 *   (`spatialScreenIndex`): the path every state the core admits takes, its
 *   layers spread or at rest;
 * - **the skins mesh**, the fallback for a state the material path refuses
 *   (its budgets, "Measured"). It has no spatial order, but it draws one skin
 *   per plane, the side the eye is on (`folded3dDrawPasses`), and a skin holds
 *   exactly the layer seen in each of that plane's cells. So the paper under a
 *   pixel is the nearest triangle of the skins the eye sees, read back to its
 *   face through its slot, and the render model's material, which the engine
 *   always sends, places a sheet point of a face and reads one back. The skins
 *   mesh never spreads ("Spread unavailable"): its paper is at rest.
 *
 * Material sheet points are the render model's (`material.sheet`, the
 * kernel's units); the map converts Fold's.
 *
 * Pure: no React, no DOM, no worker.
 */
import {
  projectViewPoint,
  toViewSpace,
  viewDepthAxis,
  type CameraUniforms,
} from '@treemaker/origami-simulator';
import {
  FOLDED_3D_FACE_ATTR_STRIDE,
  type OristudioCpFolded3dRenderModel,
} from '../../../engine/oristudioCpTypes';
import { toSimBasis, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { spatialScreenIndex } from '../../../paper3d/spatialScreenIndex';
import type { Vec3 } from './foldPlacedCamera';

/** A point of the unfolded sheet in the render model's material units. */
export type FoldMaterialSheet = readonly [number, number];

/** The paper drawn under a pixel. */
export interface FoldPictureHit {
  face: number;
  /** Its material sheet point there. */
  sheet: [number, number];
  /** Where on the paper, in the mesh's basis (the renderer's, centroid-relative), as drawn. */
  at: Vec3;
}

/** Where a face's sheet point is drawn. */
export interface FoldPictureDrawn {
  /** Device px of the frame. */
  point: readonly [number, number];
  /** Whether it is the paper drawn there: no nearer paper covers it (see {@link FoldPictureQueries.drawn}). */
  visible(): boolean;
}

export interface FoldPictureQueries {
  /** The plane a face lies in. */
  planeOf(face: number): number;
  /** The frontmost paper under a pixel, as the picture draws it; null where none is. */
  pick(px: readonly [number, number]): FoldPictureHit | null;
  /**
   * Where a sheet point of `face` is drawn, or null when the face does not
   * hold it or it lies behind the eye. Visible where no nearer paper covers
   * it: in its own plane the layer seen there, or paper holding the same
   * sheet point (the other face on a shared crease); across planes, depth.
   */
  drawn(face: number, sheet: FoldMaterialSheet): FoldPictureDrawn | null;
  /** Where a vertex of the material is drawn in the mesh's basis: what a face's middle is read from. */
  vertex(index: number): Vec3;
}

/** The material mesh's queries: the core's screen index over the mesh as drawn. */
export function foldMaterialQueries(
  render: OristudioCpFolded3dRenderModel,
  mesh: Folded3dMesh,
  camera: CameraUniforms
): FoldPictureQueries | null {
  const material = render.material;
  if (!mesh.spatial || !material) return null;
  const index = spatialScreenIndex(mesh, camera, material.sheet);
  const vertex = (v: number): Vec3 => [
    mesh.positions[v * 3] ?? 0,
    mesh.positions[v * 3 + 1] ?? 0,
    mesh.positions[v * 3 + 2] ?? 0,
  ];
  return {
    planeOf: (face) => index.planeOf(face),
    pick: (px) => {
      const hit = index.pick([px[0], px[1]]);
      if (!hit) return null;
      const corners = mesh.topology.faceIndices.slice(
        hit.triangle * 3,
        hit.triangle * 3 + 3
      ) as ArrayLike<number>;
      const at: [number, number, number] = [0, 0, 0];
      for (let k = 0; k < 3; k += 1) {
        const p = vertex(corners[k] ?? 0);
        at[0] += hit.weights[k]! * p[0];
        at[1] += hit.weights[k]! * p[1];
        at[2] += hit.weights[k]! * p[2];
      }
      return { face: hit.face, sheet: [hit.sheet[0], hit.sheet[1]], at };
    },
    drawn: (face, sheet) => {
      const placed = index.drawn(face, sheet);
      return placed ? { point: placed.point, visible: () => index.visible(placed) } : null;
    },
    vertex,
  };
}

/** A sheet point this close to a face's outline, as a share of the sheet's span, is on it. */
const ON_FACE = 1e-7;
/** Barycentric slack for a pixel on a triangle's edge: the outline's points are on the paper. */
const ON_TRIANGLE = 1e-7;
/** Two depths this close, as a share of either, are one depth: paper on a hinge is in both planes. */
const SAME_DEPTH = 1e-5;
/** Screen cells the skins' triangles are bucketed in, px on a side. */
const CELL_PX = 24;

/** A face's place: its material sheet point ↔ its point in the mesh's basis, an affine map of the plane of its paper. */
interface FacePlace {
  s0: readonly [number, number];
  /** Two sheet edges, and their inverse. */
  e: readonly [number, number, number, number];
  inv: readonly [number, number, number, number];
  p0: Vec3;
  d1: Vec3;
  d2: Vec3;
  /** The inverse Gram matrix of `d1, d2`, for reading a point of the paper back. */
  gram: readonly [number, number, number];
  ring: readonly (readonly [number, number])[];
}

function insideConvex(
  ring: readonly (readonly [number, number])[],
  [x, y]: FoldMaterialSheet,
  epsilon: number
): boolean {
  let sign = 0;
  for (let k = 0; k < ring.length; k += 1) {
    const [ax, ay] = ring[k]!;
    const [bx, by] = ring[(k + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (!(length > 0)) continue;
    const cross = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length;
    if (Math.abs(cross) <= epsilon) continue;
    const side = Math.sign(cross);
    if (sign === 0) sign = side;
    else if (side !== sign) return false;
  }
  return ring.length >= 3;
}

/**
 * The skins mesh's queries (see the module notes): `centroid` is the kernel
 * point the mesh's positions are relative to (`FoldPlacedMesh.centroid`).
 * Null where the render model carries no material, or the mesh no skins.
 */
export function foldSkinsQueries(
  render: OristudioCpFolded3dRenderModel,
  mesh: Pick<Folded3dMesh, 'positions' | 'topology' | 'slots' | 'skins' | 'undetermined'>,
  camera: CameraUniforms,
  centroid: readonly [number, number, number]
): FoldPictureQueries | null {
  const material = render.material;
  if (!material || mesh.skins.length === 0) return null;
  const span = Math.max(1e-12, render.span || 1);
  const centre = toSimBasis([centroid[0], centroid[1], centroid[2]]);
  const toMesh = (p: readonly number[]): Vec3 => {
    const sim = toSimBasis([p[0] ?? 0, p[1] ?? 0, p[2] ?? 0]);
    return [sim[0] - centre[0], sim[1] - centre[1], sim[2] - centre[2]];
  };
  const vertex = (v: number): Vec3 => toMesh(material.positions[v] ?? [0, 0, 0]);

  // Each face's place, from the three corners of its ring that span the most paper.
  const places: (FacePlace | null)[] = material.faces.map((ring) => {
    if (ring.length < 3) return null;
    const sheet = ring.map((v) => material.sheet[v] ?? [0, 0]);
    let best: [number, number, number] | null = null;
    let area = 0;
    for (let b = 1; b < ring.length; b += 1) {
      for (let c = b + 1; c < ring.length; c += 1) {
        const cross =
          (sheet[b]![0] - sheet[0]![0]) * (sheet[c]![1] - sheet[0]![1]) -
          (sheet[b]![1] - sheet[0]![1]) * (sheet[c]![0] - sheet[0]![0]);
        if (Math.abs(cross) > area) {
          area = Math.abs(cross);
          best = [0, b, c];
        }
      }
    }
    if (!best || !(area > 1e-24)) return null;
    const [a, b, c] = best;
    const s0 = sheet[a]!;
    const e = [
      sheet[b]![0] - s0[0],
      sheet[b]![1] - s0[1],
      sheet[c]![0] - s0[0],
      sheet[c]![1] - s0[1],
    ] as const;
    const det = e[0] * e[3] - e[2] * e[1];
    const inv = [e[3] / det, -e[2] / det, -e[1] / det, e[0] / det] as const;
    const p0 = vertex(ring[a]!);
    const pb = vertex(ring[b]!);
    const pc = vertex(ring[c]!);
    const d1: Vec3 = [pb[0] - p0[0], pb[1] - p0[1], pb[2] - p0[2]];
    const d2: Vec3 = [pc[0] - p0[0], pc[1] - p0[1], pc[2] - p0[2]];
    const g11 = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
    const g12 = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
    const g22 = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
    const gd = g11 * g22 - g12 * g12;
    if (!(Math.abs(gd) > 1e-30)) return null;
    return { s0, e, inv, p0, d1, d2, gram: [g22 / gd, -g12 / gd, g11 / gd], ring: sheet };
  });
  const sheetToMesh = (place: FacePlace, [x, y]: FoldMaterialSheet): Vec3 => {
    const dx = x - place.s0[0];
    const dy = y - place.s0[1];
    const alpha = place.inv[0] * dx + place.inv[1] * dy;
    const beta = place.inv[2] * dx + place.inv[3] * dy;
    return [
      place.p0[0] + alpha * place.d1[0] + beta * place.d2[0],
      place.p0[1] + alpha * place.d1[1] + beta * place.d2[1],
      place.p0[2] + alpha * place.d1[2] + beta * place.d2[2],
    ];
  };
  const meshToSheet = (place: FacePlace, p: Vec3): [number, number] => {
    const r: Vec3 = [p[0] - place.p0[0], p[1] - place.p0[1], p[2] - place.p0[2]];
    const r1 = r[0] * place.d1[0] + r[1] * place.d1[1] + r[2] * place.d1[2];
    const r2 = r[0] * place.d2[0] + r[1] * place.d2[1] + r[2] * place.d2[2];
    const alpha = place.gram[0] * r1 + place.gram[1] * r2;
    const beta = place.gram[1] * r1 + place.gram[2] * r2;
    return [
      place.s0[0] + alpha * place.e[0] + beta * place.e[2],
      place.s0[1] + alpha * place.e[1] + beta * place.e[3],
    ];
  };

  // Every mesh vertex projected once: x, y in px, and the reciprocal eye distance (larger nearer); NaN behind the near plane.
  const near = camera.camDist * 0.1;
  const count = mesh.positions.length / 3;
  const sx = new Float64Array(count);
  const sy = new Float64Array(count);
  const sd = new Float64Array(count);
  for (let v = 0; v < count; v += 1) {
    const view = toViewSpace(
      mesh.positions[v * 3]!,
      mesh.positions[v * 3 + 1]!,
      mesh.positions[v * 3 + 2]!,
      camera
    );
    if (camera.camDist - view[2] < near) {
      sx[v] = sy[v] = sd[v] = NaN;
      continue;
    }
    const [x, y] = projectViewPoint(view, camera);
    sx[v] = x;
    sy[v] = y;
    sd[v] = 1 / (camera.camDist - view[2]);
  }

  // The slot a vertex belongs to: each slot owns a run of vertices.
  const { slots } = mesh;
  const slotOf = (v: number): number => {
    let lo = 0;
    let hi = slots.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (slots.vertexStart[mid]! <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const planeOf = (face: number): number =>
    render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1;

  // The skins the eye sees, one per plane, as the draw passes choose them, and the cells no skin holds.
  const axis = viewDepthAxis(camera.rotation);
  const runs: { start: number; count: number }[] = [];
  for (const skin of mesh.skins) {
    const depth = skin.up[0] * axis[0] + skin.up[1] * axis[1] + skin.up[2] * axis[2];
    if (skin.side === 1 ? depth >= 0 : depth < 0)
      runs.push({ start: skin.faceIndexStart, count: skin.faceIndexCount });
  }
  if (mesh.undetermined.faceIndexCount > 0)
    runs.push({ start: mesh.undetermined.faceIndexStart, count: mesh.undetermined.faceIndexCount });

  // Those triangles, bucketed by screen cell.
  const indices = mesh.topology.faceIndices;
  const triangles: number[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const run of runs) {
    for (let at = run.start; at + 3 <= run.start + run.count; at += 3) {
      const a = indices[at]!;
      const b = indices[at + 1]!;
      const c = indices[at + 2]!;
      if (Number.isNaN(sd[a]!) || Number.isNaN(sd[b]!) || Number.isNaN(sd[c]!)) continue;
      triangles.push(at);
      minX = Math.min(minX, sx[a]!, sx[b]!, sx[c]!);
      minY = Math.min(minY, sy[a]!, sy[b]!, sy[c]!);
      maxX = Math.max(maxX, sx[a]!, sx[b]!, sx[c]!);
      maxY = Math.max(maxY, sy[a]!, sy[b]!, sy[c]!);
    }
  }
  const columns = Number.isFinite(minX)
    ? Math.max(1, Math.min(512, Math.ceil((maxX - minX) / CELL_PX)))
    : 1;
  const rows = Number.isFinite(minY)
    ? Math.max(1, Math.min(512, Math.ceil((maxY - minY) / CELL_PX)))
    : 1;
  const cellW = (maxX - minX) / columns || 1;
  const cellH = (maxY - minY) / rows || 1;
  const column = (x: number) => Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / cellW)));
  const row = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cellH)));
  const cells: number[][] = Array.from({ length: columns * rows }, () => []);
  for (const at of triangles) {
    const a = indices[at]!;
    const b = indices[at + 1]!;
    const c = indices[at + 2]!;
    const x0 = column(Math.min(sx[a]!, sx[b]!, sx[c]!));
    const x1 = column(Math.max(sx[a]!, sx[b]!, sx[c]!));
    const y0 = row(Math.min(sy[a]!, sy[b]!, sy[c]!));
    const y1 = row(Math.max(sy[a]!, sy[b]!, sy[c]!));
    for (let j = y0; j <= y1; j += 1)
      for (let i = x0; i <= x1; i += 1) cells[j * columns + i]!.push(at);
  }

  /** The nearest triangle of the skins seen under a pixel — of one plane's alone, with `plane` — and where on it. */
  const nearest = (
    px: readonly [number, number],
    plane?: number
  ): { face: number; depth: number; at: Vec3 } | null => {
    if (!(px[0] >= minX - 1 && px[0] <= maxX + 1 && px[1] >= minY - 1 && px[1] <= maxY + 1))
      return null;
    let best: { face: number; depth: number; at: Vec3 } | null = null;
    for (const at of cells[row(px[1]) * columns + column(px[0])]!) {
      const a = indices[at]!;
      const b = indices[at + 1]!;
      const c = indices[at + 2]!;
      const det = (sy[b]! - sy[c]!) * (sx[a]! - sx[c]!) + (sx[c]! - sx[b]!) * (sy[a]! - sy[c]!);
      if (Math.abs(det) < 1e-12) continue;
      const u = ((sy[b]! - sy[c]!) * (px[0] - sx[c]!) + (sx[c]! - sx[b]!) * (px[1] - sy[c]!)) / det;
      const w = ((sy[c]! - sy[a]!) * (px[0] - sx[c]!) + (sx[a]! - sx[c]!) * (px[1] - sy[c]!)) / det;
      const t = 1 - u - w;
      if (u < -ON_TRIANGLE || w < -ON_TRIANGLE || t < -ON_TRIANGLE) continue;
      // The reciprocal eye distance is affine on screen under perspective.
      const depth = u * sd[a]! + w * sd[b]! + t * sd[c]!;
      if (best && depth <= best.depth) continue;
      const face = slots.face[slotOf(a)]!;
      if (plane !== undefined && planeOf(face) !== plane) continue;
      // The point on the triangle, perspective-correct.
      const ka = (u * sd[a]!) / depth;
      const kb = (w * sd[b]!) / depth;
      const kc = (t * sd[c]!) / depth;
      const point: [number, number, number] = [0, 0, 0];
      for (const [v, k] of [
        [a, ka],
        [b, kb],
        [c, kc],
      ] as const) {
        point[0] += k * mesh.positions[v * 3]!;
        point[1] += k * mesh.positions[v * 3 + 1]!;
        point[2] += k * mesh.positions[v * 3 + 2]!;
      }
      best = { face, depth, at: point };
    }
    return best;
  };

  const sheetAt = (face: number, at: Vec3): [number, number] | null => {
    const place = places[face];
    return place ? meshToSheet(place, at) : null;
  };

  return {
    planeOf,
    pick: (px) => {
      const hit = nearest(px);
      const sheet = hit ? sheetAt(hit.face, hit.at) : null;
      return hit && sheet ? { face: hit.face, sheet, at: hit.at } : null;
    },
    drawn: (face, sheet) => {
      const place = places[face];
      if (!place || !insideConvex(place.ring, sheet, ON_FACE * span)) return null;
      const at = sheetToMesh(place, sheet);
      const view = toViewSpace(at[0], at[1], at[2], camera);
      if (camera.camDist - view[2] < near) return null;
      const point = projectViewPoint(view, camera);
      const depth = 1 / (camera.camDist - view[2]);
      const plane = planeOf(face);
      return {
        point,
        visible: () => {
          // In its plane, the layer seen there, or paper holding the same sheet point.
          const own = nearest(point, plane);
          if (own && own.face !== face) {
            const seen = sheetAt(own.face, own.at);
            if (!seen || Math.hypot(seen[0] - sheet[0], seen[1] - sheet[1]) > 1e-6 * span)
              return false;
          }
          // Across planes, nearer paper covers it.
          const top = nearest(point);
          return !top || planeOf(top.face) === plane || top.depth <= depth * (1 + SAME_DEPTH);
        },
      };
    },
    vertex,
  };
}

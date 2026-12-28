import type { Point, Point3, ProjectedSpread } from './types.js';
import { createWinner, type WinnerQuery } from './visibility.js';
import {
  bounds,
  clean,
  clip,
  coincident,
  depthPlane,
  difference,
  edges,
  overlap,
  partition,
  value,
  type Box,
  type Plane,
} from './polygons.js';

export { bounds };

export class SpreadComplexityError extends Error {
  constructor() {
    super('Layer spread vector complexity limit');
    this.name = 'SpreadComplexityError';
  }
}

export interface VisibleFragment {
  triangle: number;
  face: number;
  polygon: Point[];
}
function candidates(mesh: ProjectedSpread): number[][] {
  const boxes = mesh.triangles.map((ids) => bounds(ids.map((v) => mesh.positions[v])));
  const sorted = boxes.map((_, i) => i).sort((a, b) => boxes[a][0] - boxes[b][0]);
  const neighbors = boxes.map(() => [] as number[]);
  let active: number[] = [];
  let pairs = 0;
  for (const a of sorted) {
    active = active.filter((b) => boxes[b][2] >= boxes[a][0]);
    for (const b of active)
      if (overlap(boxes[a], boxes[b])) {
        if (++pairs > 2_000_000) throw new SpreadComplexityError();
        neighbors[a].push(b);
        neighbors[b].push(a);
      }
    active.push(a);
  }
  return neighbors;
}

/** Exact vector counterpart of rank bands and local masks, including cycle
 * fallback. Run in the capture worker, never during a pointer move. A bounded
 * arrangement avoids unbounded allocations on pathological projected meshes.
 */
export function visibleFragments(mesh: ProjectedSpread, budget = 2_000_000): VisibleFragment[] {
  const polygons = mesh.triangles.map((ids) =>
    clean(ids.map((v) => mesh.positions[v].slice(0, 2) as Point))
  );
  const planes = mesh.triangles.map((ids) => depthPlane(ids.map((v) => mesh.positions[v])));
  const neighbors = candidates(mesh),
    out: VisibleFragment[] = [];
  let work = 0;
  const charge = () => {
    if (++work > budget) throw new SpreadComplexityError();
  };
  for (let t = 0; t < polygons.length; t++) {
    const own = planes[t];
    if (!own || !polygons[t].length) continue;
    const face = mesh.triangleFaces[t];
    const ranks = mesh.visibility.ranks;
    if (ranks) {
      let pieces = [polygons[t]];
      for (const other of neighbors[t]) {
        const f = mesh.triangleFaces[other],
          plane = planes[other];
        if (!plane || !polygons[other].length || ranks[f] < ranks[face]) continue;
        let mask = polygons[other];
        if (ranks[f] === ranks[face]) {
          const delta = difference(plane, own);
          // Exact ties follow triangle draw order, consistently with picking.
          if (coincident(delta)) {
            if (other < t) continue;
          } else mask = clip(mask, delta);
        }
        if (!mask.length) continue;
        pieces = pieces.flatMap((p) => {
          charge();
          return partition(p, mask).outside;
        });
        if (!pieces.length) break;
      }
      for (const polygon of pieces) out.push({ triangle: t, face, polygon });
      continue;
    }
    // Partial orders and cycles are resolved below using direct blockers.
  }
  if (!mesh.visibility.ranks) return maskedFragments(mesh, polygons, planes, neighbors, charge);

  return out;
}

interface Piece extends VisibleFragment {
  box: Box;
}

/** Each face's blockers as a set, one set per list: the faces of a display
 * layer share their list (`spatialVisibility`), so a layer costs one set
 * however many faces it has. */
function sharedSets(above: readonly (readonly number[])[]): ReadonlySet<number>[] {
  const sets = new Map<readonly number[], ReadonlySet<number>>();
  return above.map((list) => {
    let set = sets.get(list);
    if (!set) sets.set(list, (set = new Set(list)));
    return set;
  });
}
function maskedFragments(
  mesh: ProjectedSpread,
  polygons: Point[][],
  planes: (Plane | null)[],
  neighbors: number[][],
  charge: () => void
): VisibleFragment[] {
  const original: Piece[] = polygons.flatMap((polygon, triangle) =>
    planes[triangle] && polygon.length
      ? [{ triangle, face: mesh.triangleFaces[triangle], polygon, box: bounds(polygon) }]
      : []
  );
  const boxes = polygons.map(bounds);
  const subtract = (pieces: Point[][], mask: Point[], box: Box): Point[][] =>
    pieces.flatMap((p) => {
      if (!overlap(bounds(p), box)) return [p];
      charge();
      return partition(p, mask).outside;
    });
  const blockerSets = sharedSets(mesh.visibility.above);
  const survivors: Piece[] = [];
  for (const own of original) {
    const blockers = blockerSets[own.face]!;
    let pieces = [own.polygon];
    for (const other of neighbors[own.triangle]) {
      if (!polygons[other].length || !blockers.has(mesh.triangleFaces[other])) continue;
      pieces = subtract(pieces, polygons[other], boxes[other]);
      if (!pieces.length) break;
    }
    for (const polygon of pieces) survivors.push({ ...own, polygon, box: bounds(polygon) });
  }
  // Subtract the union of surviving coverage from the physical baseline.
  // Only all-masked projected cycles need this fallback, so a spatial plane
  // whose blockers close no cycle skips it.
  const { planeOf, planeCyclic } = mesh.visibility;
  const fallback: Piece[] = [];
  for (const own of mesh.visibility.cyclic === false ? [] : original) {
    if (planeOf && planeCyclic && planeCyclic[planeOf[own.face]] === false) continue;
    let pieces = [own.polygon];
    for (const other of survivors) {
      if (
        mesh.visibility.planeOf &&
        mesh.visibility.planeOf[own.face] !== mesh.visibility.planeOf[other.face]
      )
        continue;
      if (!overlap(own.box, other.box)) continue;
      pieces = subtract(pieces, other.polygon, other.box);
      if (!pieces.length) break;
    }
    for (const polygon of pieces) fallback.push({ ...own, polygon, box: bounds(polygon) });
  }
  const physical = (input: Piece[]): VisibleFragment[] => {
    const out: VisibleFragment[] = [];
    // Sorting gives an X broad phase without allocating an all-pairs matrix.
    const sorted = [...input].sort((a, b) => a.box[0] - b.box[0]);
    for (const own of input) {
      let pieces = [own.polygon];
      for (const other of sorted) {
        if (other.box[0] > own.box[2]) break;
        if (other.triangle === own.triangle || !overlap(own.box, other.box)) continue;
        const delta = difference(planes[other.triangle]!, planes[own.triangle]!);
        let mask = other.polygon;
        if (coincident(delta)) {
          if (other.triangle < own.triangle) continue;
        } else mask = clip(mask, delta);
        if (!mask.length) continue;
        pieces = subtract(pieces, mask, bounds(mask));
        if (!pieces.length) break;
      }
      for (const polygon of pieces) out.push({ triangle: own.triangle, face: own.face, polygon });
    }
    return out;
  };
  return mesh.visibility.planeOf
    ? physical([...fallback, ...survivors])
    : [...physical(fallback), ...physical(survivors)];
}

/** Prepare once for all the ink in one immutable posed mesh. This is scoped to
 * the capture, not a persistent cache: camera/pose changes get fresh planes. */
export function createLineClipper(
  mesh: ProjectedSpread
): (face: number, a: Point3, b: Point3) => [number, number][] {
  const winner = createWinner(mesh.visibility);
  const direct = sharedSets(mesh.visibility.above);
  const owners = new Map<number, number>();
  const geometry = mesh.triangles.map((ids, triangle) => {
    owners.set(mesh.triangleFaces[triangle], triangle);
    const points = ids.map((v) => mesh.positions[v]);
    const [a, b, c] = points;
    const x = b[0] - a[0],
      y = b[1] - a[1],
      u = c[0] - a[0],
      v = c[1] - a[1];
    return {
      box: bounds(points),
      edges: edges(points.map((p) => [p[0], p[1]])),
      plane: depthPlane(points),
      triangle,
      face: mesh.triangleFaces[triangle],
      points,
      x,
      y,
      u,
      v,
      determinant: x * v - y * u,
    };
  });
  const near = boxIndex(geometry.map((g) => g.box));
  return (face, a, b) =>
    lineIntervals(mesh, face, a, b, geometry, owners.get(face) ?? -1, winner, direct[face], near);
}

/**
 * The boxes that may overlap a query box, in ascending index order: a grid
 * over the boxes' extent, about one box per cell, so a short crease visits the
 * few triangles near it instead of every one. Boxes that touch share a cell
 * (both ends floor the same coordinate), so nothing `overlap` would keep is
 * left out; the caller still tests `overlap` itself. Where the boxes are
 * large — on average as many cells as a row of the grid, as in a stack whose
 * triangles all cover the same paper — every cell holds most of them and a
 * query would visit each many times over, so it is every box, as without a
 * grid.
 */
function boxIndex(boxes: readonly Box[]): (box: Box) => number[] {
  const every = boxes.map((_, i) => i);
  const [x0, y0, x1, y1] = boxes.reduce<Box>(
    (all, b) => [
      Math.min(all[0], b[0]),
      Math.min(all[1], b[1]),
      Math.max(all[2], b[2]),
      Math.max(all[3], b[3]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity]
  );
  const n = Math.max(1, Math.ceil(Math.sqrt(boxes.length)));
  const w = (x1 - x0) / n,
    h = (y1 - y0) / n;
  if (!(w > 0 && h > 0) || !Number.isFinite(w + h)) return () => every;
  const column = (x: number) => Math.min(n - 1, Math.max(0, Math.floor((x - x0) / w)));
  const row = (y: number) => Math.min(n - 1, Math.max(0, Math.floor((y - y0) / h)));
  let entries = 0;
  for (const b of boxes) entries += (row(b[3]) - row(b[1]) + 1) * (column(b[2]) - column(b[0]) + 1);
  if (entries >= n * boxes.length) return () => every;
  const cells: number[][] = Array.from({ length: n * n }, () => []);
  boxes.forEach((b, i) => {
    for (let r = row(b[1]); r <= row(b[3]); r++)
      for (let c = column(b[0]); c <= column(b[2]); c++) cells[r * n + c].push(i);
  });
  const seen = new Uint32Array(boxes.length);
  let stamp = 0;
  return (box) => {
    if (++stamp === 0xffffffff) {
      seen.fill(0);
      stamp = 1;
    }
    const found: number[] = [];
    for (let r = row(box[1]); r <= row(box[3]); r++)
      for (let c = column(box[0]); c <= column(box[2]); c++)
        for (const i of cells[r * n + c])
          if (seen[i] !== stamp) {
            seen[i] = stamp;
            found.push(i);
          }
    return found.sort((p, q) => p - q);
  };
}

interface LineTriangle {
  box: Box;
  edges: Plane[];
  plane: Plane | null;
  triangle: number;
  face: number;
  points: Point3[];
  x: number;
  y: number;
  u: number;
  v: number;
  determinant: number;
}

interface LineCandidate {
  triangle: LineTriangle;
  lo: number;
  hi: number;
}

/** Conservative segment coverage interval. Keep the original cuts and exact
 * midpoint predicate below; this only avoids testing triangles that cannot
 * cover that midpoint. The padding includes the barycentric coverage epsilon
 * and roundoff from subtracting coordinates far from the origin. */
function lineCandidate(triangle: LineTriangle, a: Point3, b: Point3): LineCandidate | null {
  const { x, y, u, v, determinant, points } = triangle;
  if (Math.abs(determinant) < 1e-16) return null;
  const weights = (p: Point3) => {
    const qx = p[0] - points[0][0],
      qy = p[1] - points[0][1];
    const wb = (qx * v - qy * u) / determinant;
    const wc = (x * qy - y * qx) / determinant;
    return [1 - wb - wc, wb, wc];
  };
  const magnitude = Math.max(
    1,
    Math.abs(a[0]),
    Math.abs(a[1]),
    Math.abs(b[0]),
    Math.abs(b[1]),
    Math.abs(points[0][0]),
    Math.abs(points[0][1])
  );
  const tolerance =
    1e-9 +
    (128 * Number.EPSILON * magnitude * (Math.abs(x) + Math.abs(y) + Math.abs(u) + Math.abs(v))) /
      Math.abs(determinant);
  const wa = weights(a),
    wb = weights(b);
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 3; i++) {
    const va = wa[i] + tolerance,
      vb = wb[i] + tolerance;
    if (va < 0 && vb < 0) return null;
    if (va < 0) lo = Math.max(lo, va / (va - vb));
    else if (vb < 0) hi = Math.min(hi, va / (va - vb));
  }
  return hi >= lo ? { triangle, lo, hi } : null;
}

/** Walk increasing sample parameters, preserving triangle order for exact tie
 * behavior. Most of the bbox neighbors cover only a small part of an edge. */
function sweepCandidates(candidates: LineCandidate[]): (t: number) => LineTriangle[] {
  const starts = [...candidates].sort((a, b) => a.lo - b.lo);
  const ends = [...candidates].sort((a, b) => a.hi - b.hi);
  const active: LineTriangle[] = [];
  let start = 0,
    end = 0;
  const index = (triangle: LineTriangle) => {
    let lo = 0,
      hi = active.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (active[mid].triangle < triangle.triangle) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (t) => {
    while (start < starts.length && starts[start].lo <= t) {
      const triangle = starts[start++].triangle;
      active.splice(index(triangle), 0, triangle);
    }
    while (end < ends.length && ends[end].hi < t) {
      const triangle = ends[end++].triangle;
      active.splice(index(triangle), 1);
    }
    return active;
  };
}

/** The same barycentric arithmetic/coverage tolerance as picking, without
 * rebuilding corners and allocating weights for every interval/triangle pair. */
function coveredDepth(t: LineTriangle, px: number, py: number, depth = true): number | null {
  if (Math.abs(t.determinant) < 1e-16) return null;
  const qx = px - t.points[0][0],
    qy = py - t.points[0][1];
  const wb = (qx * t.v - qy * t.u) / t.determinant;
  const wc = (t.x * qy - t.y * qx) / t.determinant;
  const wa = 1 - wb - wc;
  if (Math.min(wa, wb, wc) < -1e-9) return null;
  return depth ? 0 + wa * t.points[0][2] + wb * t.points[1][2] + wc * t.points[2][2] : 0;
}

/** Visibility intervals of original, material-owned ink. */
export function visibleLine(
  mesh: ProjectedSpread,
  face: number,
  a: Point3,
  b: Point3
): [number, number][] {
  return createLineClipper(mesh)(face, a, b);
}

function lineIntervals(
  mesh: ProjectedSpread,
  face: number,
  a: Point3,
  b: Point3,
  geometry: LineTriangle[],
  owner: number,
  winner: WinnerQuery,
  blockers: ReadonlySet<number>,
  near: (box: Box) => number[]
): [number, number][] {
  const box = bounds([a, b]);
  const cuts = [0, 1];
  const higher: LineCandidate[] = [],
    peers: LineCandidate[] = [];
  const ranks = mesh.visibility.ranks;
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  for (const t of near(box)) {
    const triangle = geometry[t];
    if (!overlap(box, triangle.box)) continue;
    // Convex coverage at both endpoints proves the whole segment is hidden.
    // Only acyclic pairwise order permits this shortcut: a projected cycle
    // can mask every participant and require the physical fallback.
    const orderedBlocker = ranks
      ? ranks[triangle.face] > ranks[face]
      : mesh.visibility.cyclic === false && blockers.has(triangle.face);
    if (
      orderedBlocker &&
      coveredDepth(triangle, a[0], a[1], false) !== null &&
      coveredDepth(triangle, b[0], b[1], false) !== null
    )
      return [];
    const candidate = lineCandidate(triangle, a, b);
    if (candidate) {
      if (!ranks || ranks[triangle.face] === ranks[face]) peers.push(candidate);
      if (orderedBlocker) higher.push(candidate);
    }
    for (const edge of triangle.edges) {
      const va = edge.x * (a[0] - edge.origin[0]) + edge.y * (a[1] - edge.origin[1]) + edge.z,
        vb = edge.x * (b[0] - edge.origin[0]) + edge.y * (b[1] - edge.origin[1]) + edge.z,
        denom = va - vb;
      if (Math.abs(denom) > 1e-14) {
        const u = va / denom;
        if (u > 0 && u < 1) cuts.push(u);
      }
    }
    const plane = triangle.plane;
    if (plane) {
      const va = a[2] - value(plane, [a[0], a[1]]),
        vb = b[2] - value(plane, [b[0], b[1]]);
      if (Math.abs(va - vb) > 1e-14) {
        const u = va / (va - vb);
        if (u > 0 && u < 1) cuts.push(u);
      }
    }
  }
  cuts.sort((u, v) => u - v);
  const activePeers = sweepCandidates(peers);
  const activeHigher = sweepCandidates(higher);
  const out: [number, number][] = [];
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1],
      hi = cuts[i];
    if (hi - lo < 1e-9) continue;
    const u = (lo + hi) / 2;
    const px = a[0] + u * dx,
      py = a[1] + u * dy;
    // A direct blocker (or an equivalent higher band) settles this interval.
    // Keep all cuts above, so the remaining interval endpoints are unchanged.
    if (activeHigher(u).some((triangle) => coveredDepth(triangle, px, py, false) !== null))
      continue;
    const covering: { face: number; triangle: number; depth: number }[] = [];
    for (const triangle of activePeers(u)) {
      const depth = coveredDepth(triangle, px, py);
      if (depth !== null)
        covering.push({ face: triangle.face, triangle: triangle.triangle, depth });
    }
    // Ink already carries its material owner and interpolated depth. At an
    // outline, roundoff can place its midpoint just outside the owner's fill;
    // do not rediscover that ownership with a point-in-triangle test. Other
    // covering faces still occlude it through the same rank/cycle/depth rule.
    const pick = winner([...covering, { face, triangle: owner, depth: a[2] + u * (b[2] - a[2]) }]);
    if (pick?.face !== face) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - lo) < 1e-9) last[1] = hi;
    else out.push([lo, hi]);
  }
  return out;
}

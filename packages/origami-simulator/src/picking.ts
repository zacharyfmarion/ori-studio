// Which crease-pattern faces of a drawn model lie under a point or a rectangle.
//
// Everything here projects through `projectVertices`, the vertex shader's own
// matrix (reflection included) applied on the CPU, so a pick answers for the
// picture on screen rather than for a second transcription of it. Surfaces are
// compared by `screenDepth`, which mixes linearly across the screen as the GPU's
// depth buffer does, and by the finished fold where the picture was
// (`foldedOrder.ts`).
//
// Faces are the source faces of the crease pattern — triangles joined across
// the triangulation's diagonals (`sourceFaceGroups`) — and are named by their
// group id.
import { coveringTriangles, type FoldedOrder } from './foldedOrder.js';
import { cursorRay, projectVertices, screenDepth, type CameraUniforms } from './webgl/camera.js';

export interface PickTopology {
  /** Triangles, three vertex indices each. */
  indices: Uint32Array;
  /** The source face each triangle belongs to (`sourceFaceGroups`). */
  faceGroups: Int32Array;
  /** The order of the finished fold, where the picture was drawn in it. */
  foldedOrder?: FoldedOrder;
}

/** A rectangle in drawing-buffer pixels, top-left origin. */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface PickOptions {
  /**
   * Whether the picture was drawn with the perspective divide. The GPU path
   * draws in perspective; the canvas-2D fallback is orthographic, and a pick
   * has to project the way the screen it answers for did.
   */
  perspective: boolean;
}

/**
 * Every face whose projected centre lies inside `rect`, at any depth.
 *
 * The centre is the face's area-weighted centroid in 3D, projected — so a big
 * face that only passes under the rectangle is not picked, while every layer of
 * a stacked flap centred inside it is, hidden ones included.
 */
export function facesWithCentreIn(
  positions: Float32Array,
  topology: PickTopology,
  camera: CameraUniforms,
  rect: ScreenRect,
  options: PickOptions
): number[] {
  const centres = faceCentroids(positions, topology);
  const projected = projectVertices(centres.points, camera, { perspective: options.perspective });
  const picked: number[] = [];
  for (let i = 0; i < centres.faces.length; i += 1) {
    const x = projected.screen[i * 2]!;
    const y = projected.screen[i * 2 + 1]!;
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
      picked.push(centres.faces[i]!);
  }
  return picked;
}

/**
 * Every face with a visible part inside `rect`: a depth buffer over the
 * rectangle, sampled once per `sampleStep` pixels at sample centres.
 *
 * Sample at screen resolution. Coarser sampling misses the slivers a folded
 * model is full of (a 256×256 cap found 434 of the 808 faces full resolution
 * finds on a dense model). Ties go to the later triangle, as the GPU's `LEQUAL`
 * depth test does — coincident layers of a flat-folded model are ambiguous
 * either way, exactly as the display z-fights between them.
 */
export function facesVisibleIn(
  positions: Float32Array,
  topology: PickTopology,
  camera: CameraUniforms,
  rect: ScreenRect,
  options: PickOptions & { sampleStep: number }
): number[] {
  const step = Math.max(1e-6, options.sampleStep);
  const columns = Math.max(1, Math.floor((rect.right - rect.left) / step));
  const rows = Math.max(1, Math.floor((rect.bottom - rect.top) / step));
  const winners = rasterizeFrontmost(positions, topology, camera, options, {
    originX: rect.left,
    originY: rect.top,
    step,
    columns,
    rows,
  });
  const picked = new Set<number>();
  for (const triangle of winners) if (triangle >= 0) picked.add(topology.faceGroups[triangle]!);
  return [...picked];
}

/** The face drawn frontmost at `point`, or null where the model is not. */
export function frontmostFaceAt(
  positions: Float32Array,
  topology: PickTopology,
  camera: CameraUniforms,
  point: ScreenPoint,
  options: PickOptions
): number | null {
  const triangle = frontmostTriangleAt(positions, topology, camera, point, options);
  return triangle === null ? null : topology.faceGroups[triangle]!;
}

/**
 * The point of the paper under a press: the frontmost triangle there, its source
 * face, and the barycentric weights of the spot the cursor's ray meets it — the
 * point itself, not the nearest vertex, which can sit on the hinge it should
 * swing about.
 */
export interface SurfaceHit {
  triangle: number;
  face: number;
  nodes: [number, number, number];
  weights: [number, number, number];
}

/** What a press at `point` lands on, or null where the model is not. */
export function frontmostHitAt(
  positions: Float32Array,
  topology: PickTopology,
  camera: CameraUniforms,
  point: ScreenPoint,
  options: PickOptions
): SurfaceHit | null {
  const triangle = frontmostTriangleAt(positions, topology, camera, point, options);
  if (triangle === null) return null;
  const nodes: [number, number, number] = [
    topology.indices[triangle * 3]!,
    topology.indices[triangle * 3 + 1]!,
    topology.indices[triangle * 3 + 2]!,
  ];
  const ray = cursorRay(point, camera, { perspective: options.perspective });
  return {
    triangle,
    face: topology.faceGroups[triangle]!,
    nodes,
    weights: rayWeights(positions, nodes, ray) ?? [1 / 3, 1 / 3, 1 / 3],
  };
}

function frontmostTriangleAt(
  positions: Float32Array,
  topology: PickTopology,
  camera: CameraUniforms,
  point: ScreenPoint,
  options: PickOptions
): number | null {
  const [triangle] = rasterizeFrontmost(positions, topology, camera, options, {
    // One sample, centred on the point.
    originX: point.x - 0.5,
    originY: point.y - 0.5,
    step: 1,
    columns: 1,
    rows: 1,
  });
  return triangle !== undefined && triangle >= 0 ? triangle : null;
}

/**
 * Where a ray meets a triangle's plane, as barycentric weights clamped into the
 * triangle; null when the triangle is edge-on to it.
 */
function rayWeights(
  positions: Float32Array,
  nodes: readonly [number, number, number],
  ray: { origin: readonly [number, number, number]; direction: readonly [number, number, number] }
): [number, number, number] | null {
  const at = (node: number, axis: number) => positions[node * 3 + axis]!;
  const a = [at(nodes[0], 0), at(nodes[0], 1), at(nodes[0], 2)] as const;
  const u = [at(nodes[1], 0) - a[0], at(nodes[1], 1) - a[1], at(nodes[1], 2) - a[2]] as const;
  const v = [at(nodes[2], 0) - a[0], at(nodes[2], 1) - a[1], at(nodes[2], 2) - a[2]] as const;
  const normal = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ] as const;
  const area2 = normal[0] * normal[0] + normal[1] * normal[1] + normal[2] * normal[2];
  const facing =
    normal[0] * ray.direction[0] + normal[1] * ray.direction[1] + normal[2] * ray.direction[2];
  if (area2 <= 0 || Math.abs(facing) <= 1e-9 * Math.sqrt(area2)) return null;
  const toA = [a[0] - ray.origin[0], a[1] - ray.origin[1], a[2] - ray.origin[2]];
  const t = (normal[0] * toA[0]! + normal[1] * toA[1]! + normal[2] * toA[2]!) / facing;
  const p = [
    ray.origin[0] + ray.direction[0] * t - a[0],
    ray.origin[1] + ray.direction[1] * t - a[1],
    ray.origin[2] + ray.direction[2] * t - a[2],
  ];
  // p = s·u + r·v, solved through the normal: the weights of nodes 1 and 2.
  const pv = [
    p[1]! * v[2] - p[2]! * v[1],
    p[2]! * v[0] - p[0]! * v[2],
    p[0]! * v[1] - p[1]! * v[0],
  ];
  const up = [
    u[1] * p[2]! - u[2] * p[1]!,
    u[2] * p[0]! - u[0] * p[2]!,
    u[0] * p[1]! - u[1] * p[0]!,
  ];
  const s1 = (pv[0]! * normal[0] + pv[1]! * normal[1] + pv[2]! * normal[2]) / area2;
  const s2 = (up[0]! * normal[0] + up[1]! * normal[1] + up[2]! * normal[2]) / area2;
  const weights = [1 - s1 - s2, s1, s2].map((weight) => Math.max(0, weight));
  const sum = weights[0]! + weights[1]! + weights[2]!;
  if (!(sum > 0)) return null;
  return [weights[0]! / sum, weights[1]! / sum, weights[2]! / sum];
}

/**
 * Scale a rectangle between two pixel spaces of the same picture — a drag
 * measured in CSS pixels to the drawing buffer the camera is sized in — and
 * normalise it, so a drag up and to the left gives the same rectangle as one
 * down and to the right.
 */
export function scaleRect(
  rect: ScreenRect,
  from: { width: number; height: number },
  to: { width: number; height: number }
): ScreenRect {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  return {
    left: Math.min(rect.left, rect.right) * sx,
    right: Math.max(rect.left, rect.right) * sx,
    top: Math.min(rect.top, rect.bottom) * sy,
    bottom: Math.max(rect.top, rect.bottom) * sy,
  };
}

interface SampleGrid {
  originX: number;
  originY: number;
  step: number;
  columns: number;
  rows: number;
}

/**
 * The triangle that shows at each sample of `grid`, -1 where nothing is drawn.
 * Samples sit at cell centres, `origin + (i + 0.5) · step`.
 */
function rasterizeFrontmost(
  positions: Float32Array,
  topology: PickTopology,
  camera: CameraUniforms,
  options: PickOptions,
  grid: SampleGrid
): Int32Array {
  const samples = grid.columns * grid.rows;
  const winner = new Int32Array(samples).fill(-1);
  const depth = new Float32Array(samples).fill(Number.NEGATIVE_INFINITY);
  const { triangles, visit } = drawnTriangles(positions, topology, camera, options, grid);
  const paint = (triangle: number, open?: (sample: number) => boolean) =>
    visit(triangle, (sample, z) => {
      if (z < depth[sample]! || open?.(sample) === false) return;
      depth[sample] = z;
      winner[sample] = triangle;
    });
  if (!topology.foldedOrder) {
    for (const { source } of triangles) paint(source);
    return winner;
  }

  // Each where nothing is over it, all that share what is over them at once.
  const alike = new Map<readonly number[], number[]>();
  const mesh = { positions, faceIndices: topology.indices };
  coveringTriangles(topology.foldedOrder, triangles, mesh).forEach((over, i) => {
    const list = alike.get(over);
    if (list) list.push(triangles[i]!.source);
    else alike.set(over, [triangles[i]!.source]);
  });
  /** The last of those found to be covered at a sample, by its number from 1. */
  const covered = new Int32Array(samples);
  let round = 0;
  for (const [over, under] of alike) {
    round += 1;
    for (const i of over) visit(triangles[i]!.source, (sample) => (covered[sample] = round));
    for (const triangle of under) paint(triangle, (sample) => covered[sample] !== round);
  }
  // Paper there, and all of it under some other: the nearest.
  const left = winner.map((triangle, sample) => (triangle < 0 && covered[sample]! > 0 ? 1 : 0));
  if (left.includes(1)) {
    for (const { source } of triangles) paint(source, (sample) => left[sample] === 1);
  }
  return winner;
}

/** The triangles a picture draws, and a walk over the samples of a grid that lie in one. */
function drawnTriangles(
  positions: Float32Array,
  { indices, faceGroups }: PickTopology,
  camera: CameraUniforms,
  options: PickOptions,
  grid: SampleGrid
) {
  const { screen, view } = projectVertices(positions, camera, { perspective: options.perspective });
  const gridRight = grid.originX + grid.columns * grid.step;
  const gridBottom = grid.originY + grid.rows * grid.step;
  /** Twice its area on the page, positive where it turns clockwise there. */
  const areaOf = (t: number): number => {
    const [a, b, c] = [indices[t * 3]! * 2, indices[t * 3 + 1]! * 2, indices[t * 3 + 2]! * 2];
    return (
      (screen[b + 1]! - screen[c + 1]!) * (screen[a]! - screen[c]!) +
      (screen[c]! - screen[b]!) * (screen[a + 1]! - screen[c + 1]!)
    );
  };
  const triangles: Array<{ source: number; winding: number }> = [];
  for (let t = 0; t < faceGroups.length; t += 1) {
    const area = areaOf(t);
    // A triangle seen edge-on covers no pixel.
    if (Math.abs(area) >= 1e-12) triangles.push({ source: t, winding: -area });
  }

  /** `found` hears of each sample in triangle `t`, and how near the triangle is there. */
  const visit = (t: number, found: (sample: number, z: number) => void): void => {
    const a = indices[t * 3]!;
    const b = indices[t * 3 + 1]!;
    const c = indices[t * 3 + 2]!;
    const ax = screen[a * 2]!;
    const ay = screen[a * 2 + 1]!;
    const bx = screen[b * 2]!;
    const by = screen[b * 2 + 1]!;
    const cx = screen[c * 2]!;
    const cy = screen[c * 2 + 1]!;
    const minX = Math.max(grid.originX, Math.min(ax, bx, cx));
    const maxX = Math.min(gridRight, Math.max(ax, bx, cx));
    const minY = Math.max(grid.originY, Math.min(ay, by, cy));
    const maxY = Math.min(gridBottom, Math.max(ay, by, cy));
    if (minX > maxX || minY > maxY) return;
    const area = areaOf(t);
    const za = screenDepth(view[a * 3 + 2]!, camera, options.perspective);
    const zb = screenDepth(view[b * 3 + 2]!, camera, options.perspective);
    const zc = screenDepth(view[c * 3 + 2]!, camera, options.perspective);

    const firstColumn = Math.max(0, Math.floor((minX - grid.originX) / grid.step - 0.5));
    const lastColumn = Math.min(
      grid.columns - 1,
      Math.ceil((maxX - grid.originX) / grid.step - 0.5)
    );
    const firstRow = Math.max(0, Math.floor((minY - grid.originY) / grid.step - 0.5));
    const lastRow = Math.min(grid.rows - 1, Math.ceil((maxY - grid.originY) / grid.step - 0.5));
    for (let row = firstRow; row <= lastRow; row += 1) {
      const py = grid.originY + (row + 0.5) * grid.step;
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const px = grid.originX + (column + 0.5) * grid.step;
        const w1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / area;
        const w2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / area;
        const w3 = 1 - w1 - w2;
        if (w1 < 0 || w2 < 0 || w3 < 0) continue;
        // Larger depth is nearer the eye (see `toViewSpace`).
        found(row * grid.columns + column, w1 * za + w2 * zb + w3 * zc);
      }
    }
  };
  return { triangles, visit };
}

/** Each face's area-weighted centroid, as a flat point list beside the face ids. */
function faceCentroids(
  positions: Float32Array,
  topology: PickTopology
): { points: Float32Array; faces: number[] } {
  const sums = new Map<number, [number, number, number, number]>();
  const { indices, faceGroups } = topology;
  for (let t = 0; t < faceGroups.length; t += 1) {
    const a = indices[t * 3]! * 3;
    const b = indices[t * 3 + 1]! * 3;
    const c = indices[t * 3 + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!;
    const vy = positions[c + 1]! - positions[a + 1]!;
    const vz = positions[c + 2]! - positions[a + 2]!;
    // A degenerate triangle still has a position; weigh it by a sliver so a
    // face made only of slivers keeps one.
    const area = Math.max(
      Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2,
      1e-12
    );
    const sum = sums.get(faceGroups[t]!) ?? [0, 0, 0, 0];
    sum[0] += ((positions[a]! + positions[b]! + positions[c]!) / 3) * area;
    sum[1] += ((positions[a + 1]! + positions[b + 1]! + positions[c + 1]!) / 3) * area;
    sum[2] += ((positions[a + 2]! + positions[b + 2]! + positions[c + 2]!) / 3) * area;
    sum[3] += area;
    sums.set(faceGroups[t]!, sum);
  }
  const points = new Float32Array(sums.size * 3);
  const faces: number[] = [];
  let i = 0;
  for (const [face, [x, y, z, weight]] of sums) {
    points[i * 3] = x / weight;
    points[i * 3 + 1] = y / weight;
    points[i * 3 + 2] = z / weight;
    faces.push(face);
    i += 1;
  }
  return { points, faces };
}

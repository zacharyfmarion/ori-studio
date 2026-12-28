/**
 * A moving sheet of paper as the 3D painter takes it (`foldVideoPainter.ts`).
 *
 * What it is made of, its panels' triangles and its crease marks, stays the
 * same all the way. Which panels lie together, and in what order, does not:
 * each stacking is a mesh of its own, over the same vertices. Moving the paper
 * only puts those vertices, and the planes its panels lie in, somewhere else.
 */
import {
  barycentric,
  type Point,
  type Point3,
  type SpatialPlane,
  type Triangle,
} from '@oristudio/layer-spread';
import {
  AUX_END_ON_OUTLINE_RELATIVE,
  EDGE_BOUNDARY_A,
  EDGE_BOUNDARY_B,
  EDGE_CODE,
  auxEndsOnOutline,
  edgeBoundaryFlags,
  edgeCreaseRuns,
  packCreaseRuns,
  sheetExtent,
  type CreaseRun,
  type EdgeBoundaryTopology,
  type EdgeCode,
} from '@treemaker/origami-simulator';
import {
  creaseJoins,
  joinedCreases,
  runAlong,
  type CreaseStretch,
} from '../../lib/paper/wholeCreases';
import type { Folded3dRange } from '../../paper3d/folded3dMesh';
import type { Folded3dMeshPayload } from '../../paper3d/foldedMeshSource';
import { triangulateSpreadFace } from '../../paper3d/triangulateSpreadFace';
import {
  FOLD_PANEL_EDGE,
  type FoldMovingPaper,
  type FoldStacking,
} from '../engine/foldEngineMotionWire';

/** How a plane lies: which way its front faces, and a point of it. */
export type FoldPlaneFrame = Pick<SpatialPlane, 'normal' | 'origin'>;

/** The part of a crease mark that lies on one triangle, which carries it along. */
interface MarkPiece {
  /** The mark, by its place in the paper's list. */
  mark: number;
  triangle: Triangle;
  /** Its two ends, each as shares of the triangle's corners. */
  ends: readonly [Point3, Point3];
}

export interface FoldMovingMesh {
  paper: FoldMovingPaper;
  /** Each panel's triangles, as vertices, counter-clockwise on the sheet. */
  triangles: readonly (readonly Triangle[])[];
  /** Each panel's pieces of crease marks. Their ends are vertices too, after the sheet's, in this order. */
  pieces: readonly (readonly MarkPiece[])[];
  /** Every vertex on the unfolded sheet: `x, y, 0`. */
  flat: Float32Array;
  /** Where every vertex is now, as the painter's position texture has it: `x, y, z, 0`. */
  places: Float32Array;
  /** How many vertices are in a row of that texture, and how many rows. */
  textureDim: number;
}

/** How far outside a triangle still counts as on it, as a share of its height: places are single floats. */
const TOUCH = AUX_END_ON_OUTLINE_RELATIVE / 2;
/** The shortest part of a mark worth a line of its own, as a share of the mark. */
const SHORTEST_PIECE = 1e-4;
/** How near two ends on the sheet are to be one place, as a share of its longer side. */
const SAME_PLACE = 1e-5;

/** A panel edge's pen. {@link FOLD_PANEL_EDGE.none} has none. */
const PENS: Partial<Record<number, EdgeCode>> = {
  [FOLD_PANEL_EDGE.border]: EDGE_CODE.border,
  [FOLD_PANEL_EDGE.mountain]: EDGE_CODE.mountain,
  [FOLD_PANEL_EDGE.valley]: EDGE_CODE.valley,
  [FOLD_PANEL_EDGE.crease]: EDGE_CODE.aux,
};

const NOTHING: Folded3dRange = {
  faceIndexStart: 0,
  faceIndexCount: 0,
  edgeStart: 0,
  edgeCount: 0,
};

/** The mesh of a paper, lying as it does at its last moment. */
export function foldMovingMesh(paper: FoldMovingPaper): FoldMovingMesh {
  const points = pointsOf(paper.sheet);
  const triangles = Array.from({ length: paper.ring_start.length - 1 }, (_, panel) =>
    triangulateSpreadFace(panelCorners(paper, panel), points)
  );
  const marks = pointsOf(paper.marks);
  const pieces = triangles.map((panel) => markPieces(marks, panel, points));
  const flat = [...points, ...pieces.flat().flatMap((piece) => pieceEnds(piece, points))];
  const textureDim = Math.ceil(Math.sqrt(flat.length));
  const mesh = {
    paper,
    triangles,
    pieces,
    flat: Float32Array.from(flat.flatMap(([x, y]) => [x, y, 0])),
    places: new Float32Array(4 * textureDim * textureDim),
    textureDim,
  };
  placeFoldPaper(mesh, 1);
  return mesh;
}

function pointsOf(list: Float32Array): Point[] {
  return Array.from({ length: list.length / 2 }, (_, k) => [list[2 * k]!, list[2 * k + 1]!]);
}

function panelCorners({ ring, ring_start }: FoldMovingPaper, panel: number): number[] {
  return Array.from(ring.subarray(ring_start[panel], ring_start[panel + 1]));
}

/** The pieces of the marks, given by their ends, that lie on a panel. */
function markPieces(marks: Point[], triangles: Triangle[], points: Point[]): MarkPiece[] {
  const pieces: MarkPiece[] = [];
  for (const triangle of triangles) {
    const corners = triangle.map((vertex) => points[vertex]!) as [Point, Point, Point];
    for (let mark = 0; 2 * mark < marks.length; mark += 1) {
      const ends = partOn(corners, marks[2 * mark]!, marks[2 * mark + 1]!);
      if (ends) pieces.push({ mark, triangle, ends });
    }
  }
  return pieces;
}

/**
 * The part of the line from `a` to `b` that lies on a triangle, its ends as
 * shares of the triangle's corners; null where none of it does.
 */
function partOn(corners: [Point, Point, Point], a: Point, b: Point): [Point3, Point3] | null {
  const from = barycentric(...corners, a);
  const to = barycentric(...corners, b);
  if (!from || !to) return null;
  let enter = 0;
  let leave = 1;
  for (let k = 0; k < 3; k += 1) {
    const start = from[k]! + TOUCH;
    const end = to[k]! + TOUCH;
    if (start < 0 && end < 0) return null;
    if (start < 0) enter = Math.max(enter, start / (start - end));
    if (end < 0) leave = Math.min(leave, start / (start - end));
  }
  if (leave - enter < SHORTEST_PIECE) return null;
  const at = (share: number) => from.map((s, k) => s + share * (to[k]! - s)) as Point3;
  return [at(enter), at(leave)];
}

function pieceEnds({ triangle, ends }: MarkPiece, points: Point[]): Point[] {
  return ends.map((shares) => {
    const along = (axis: 0 | 1) =>
      shares.reduce((sum, share, k) => sum + share * points[triangle[k]!]![axis], 0);
    return [along(0), along(1)];
  });
}

/** Put every vertex where it is `progress` of the way along, between the two moments nearest to it. */
export function placeFoldPaper(mesh: FoldMovingMesh, progress: number): void {
  const { paper, places } = mesh;
  const vertices = paper.sheet.length / 2;
  const at = momentAt(paper.moments, progress);
  const share = at % 1;
  const here = 3 * vertices * Math.floor(at);
  const next = share > 0 ? here + 3 * vertices : here;
  for (let v = 0; v < vertices; v += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const from = paper.places[here + 3 * v + axis]!;
      places[4 * v + axis] = from + share * (paper.places[next + 3 * v + axis]! - from);
    }
  }
  let end = 4 * vertices;
  for (const panel of mesh.pieces) {
    for (const { triangle, ends } of panel) {
      for (const shares of ends) {
        for (let axis = 0; axis < 3; axis += 1) {
          places[end + axis] =
            shares[0] * places[4 * triangle[0] + axis]! +
            shares[1] * places[4 * triangle[1] + axis]! +
            shares[2] * places[4 * triangle[2] + axis]!;
        }
        end += 4;
      }
    }
  }
}

/** Where `progress` falls among the moments the engine gave: 2.5 is halfway from the third to the fourth. */
export function momentAt(moments: Float32Array, progress: number): number {
  let before = moments.length - 1;
  while (before > 0 && moments[before]! > progress) before -= 1;
  const next = moments[before + 1];
  if (next === undefined) return before;
  return before + (progress - moments[before]!) / (next - moments[before]!);
}

/** Turn planes to where the paper now is, each to lie as its lead panel does. */
export function turnFoldPlanes(
  { paper, places }: FoldMovingMesh,
  lead: ArrayLike<number>,
  planes: readonly FoldPlaneFrame[]
): void {
  const { ring, ring_start } = paper;
  for (let p = 0; p < planes.length; p += 1) {
    const { normal, origin } = planes[p]!;
    const first = ring_start[lead[p]!]!;
    const last = ring_start[lead[p]! + 1]! - 1;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let corner = first; corner <= last; corner += 1) {
      const a = 4 * ring[corner]!;
      const b = 4 * ring[corner < last ? corner + 1 : first]!;
      x += (places[a + 1]! - places[b + 1]!) * (places[a + 2]! + places[b + 2]!);
      y += (places[a + 2]! - places[b + 2]!) * (places[a]! + places[b]!);
      z += (places[a]! - places[b]!) * (places[a + 1]! + places[b + 1]!);
    }
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    normal[0] = x / length;
    normal[1] = y / length;
    normal[2] = z / length;
    const corner = 4 * ring[first]!;
    origin[0] = places[corner]!;
    origin[1] = places[corner + 1]!;
    origin[2] = places[corner + 2]!;
  }
}

/**
 * How much of a stacking hides the rest of it: the triangles of every layer, once
 * for each layer it lies on, seen from the side where that comes to more.
 */
export function foldCoveringTriangles(
  { triangles }: FoldMovingMesh,
  { layer, orders }: FoldStacking
): number {
  const ofLayer: number[] = [];
  layer.forEach((l, panel) => {
    ofLayer[l] = (ofLayer[l] ?? 0) + triangles[panel]!.length;
  });
  let under = 0;
  let over = 0;
  for (let pair = 0; pair < orders.length; pair += 2) {
    under += ofLayer[layer[orders[pair]!]!]!;
    over += ofLayer[layer[orders[pair + 1]!]!]!;
  }
  return Math.max(under, over);
}

/** One stacking of the paper as a mesh, lying as the paper now does. */
export function foldStackingPayload(
  mesh: FoldMovingMesh,
  stacking: FoldStacking
): Folded3dMeshPayload & { spatial: NonNullable<Folded3dMeshPayload['spatial']> } {
  const { paper, flat, places, textureDim } = mesh;
  const faceIndices: number[] = [];
  const triangleFaces: number[] = [];
  const edgeIndices: number[] = [];
  const edgeAssignments: number[] = [];
  const edgeBeside: number[] = [];
  const edgeFaces: number[] = [];
  const ranges: Folded3dRange[] = [];
  const beside = cornersBeside(mesh);
  const line = (panel: number, from: number, to: number, pen: EdgeCode) => {
    edgeIndices.push(from, to);
    edgeAssignments.push(pen);
    edgeBeside.push(beside(from, to), beside(to, from));
    edgeFaces.push(panel);
  };
  const [firstMark, endOfMarks] = [stacking.marks[0]!, stacking.marks[1]!];
  let pieceEnd = paper.sheet.length / 2;
  mesh.triangles.forEach((triangles, panel) => {
    const faceIndexStart = faceIndices.length;
    const edgeStart = edgeAssignments.length;
    for (const triangle of triangles) {
      faceIndices.push(...triangle);
      triangleFaces.push(panel);
    }
    const corners = panelCorners(paper, panel);
    corners.forEach((corner, k) => {
      const pen = PENS[stacking.edges[paper.ring_start[panel]! + k]!];
      if (pen !== undefined) line(panel, corner, corners[(k + 1) % corners.length]!, pen);
    });
    for (const { mark } of mesh.pieces[panel]!) {
      if (mark >= firstMark && mark < endOfMarks) {
        line(panel, pieceEnd, pieceEnd + 1, EDGE_CODE.aux);
      }
      pieceEnd += 2;
    }
    ranges.push({
      faceIndexStart,
      faceIndexCount: faceIndices.length - faceIndexStart,
      edgeStart,
      edgeCount: edgeAssignments.length - edgeStart,
    });
  });
  const sheet = sheetExtent(flat);
  const lines = { edgeIndices, edgeAssignments };
  const auxRuns = packCreaseRuns(creasesOf(lines, flat, sheet));
  const planes = stackingPlanes(stacking);
  turnFoldPlanes(mesh, stacking.lead, planes);
  return {
    positions: places.slice().buffer as ArrayBuffer,
    textureDim,
    vertexCount: flat.length / 3,
    faceIndices: Uint32Array.from(faceIndices).buffer as ArrayBuffer,
    edgeIndices: Uint32Array.from(edgeIndices).buffer as ArrayBuffer,
    edgeAssignments: Uint8Array.from(edgeAssignments).buffer as ArrayBuffer,
    creaseRuns: edgeCreaseRuns({ ...lines, auxRuns }).buffer as ArrayBuffer,
    edgeBeside: Int32Array.from(edgeBeside).buffer as ArrayBuffer,
    sheet,
    spatial: { planes, ranges, triangleFaces, edgeFaces },
    // What only a mesh of visible surfaces has, or a camera fitted to the mesh reads.
    center: [0, 0, 0],
    radius: sheet,
    skins: [],
    translucent: NOTHING,
    undetermined: NOTHING,
    undeterminedFaceAlpha: 1,
  };
}

/**
 * Per line, the crease it is a piece of; null for a paper edge or a fold. Its
 * pieces meet end to end on the sheet, however the paper lies (`folded3dCreaseRuns`).
 */
function creasesOf(
  lines: EdgeBoundaryTopology,
  flat: Float32Array,
  sheet: number
): (CreaseRun | null)[] {
  const auxEnds = auxEndsOnOutline(lines, flat, sheet * AUX_END_ON_OUTLINE_RELATIVE);
  const outline = edgeBoundaryFlags({ ...lines, auxEnds }, flat.length / 3);
  const at = (end: number): Point => {
    const vertex = 3 * lines.edgeIndices[end]!;
    return [flat[vertex]!, flat[vertex + 1]!];
  };
  const creases = Array.from(lines.edgeAssignments, (pen, line) => ({ pen, line })).filter(
    ({ pen }) => pen === EDGE_CODE.aux
  );
  const stretches = creases.map(({ line }): CreaseStretch => ({
    a: at(2 * line),
    b: at(2 * line + 1),
    onBoundary: [
      (outline[line]! & EDGE_BOUNDARY_A) !== 0,
      (outline[line]! & EDGE_BOUNDARY_B) !== 0,
    ],
    layer: undefined,
  }));
  const whole = joinedCreases(stretches, creaseJoins(stretches, sheet * SAME_PLACE));
  const runs = new Array<CreaseRun | null>(lines.edgeAssignments.length).fill(null);
  creases.forEach(({ line }, k) => {
    runs[line] = runAlong(stretches[k]!, whole[k]!);
  });
  return runs;
}

/**
 * The paper on the left of a line, going from one of its ends to the other: the
 * corner of it that is furthest from the line, or -1 past the sheet's edge.
 */
function cornersBeside({
  paper,
  pieces,
  flat,
}: FoldMovingMesh): (from: number, to: number) => number {
  const vertices = flat.length / 3;
  const corners = new Map<number, number>();
  const lay = (paperThere: readonly number[], from: number, to: number) => {
    const [x, y] = [flat[3 * from]!, flat[3 * from + 1]!];
    const [dx, dy] = [flat[3 * to]! - x, flat[3 * to + 1]! - y];
    let furthest = 0;
    for (const corner of paperThere) {
      const left = dx * (flat[3 * corner + 1]! - y) - dy * (flat[3 * corner]! - x);
      if (left <= furthest) continue;
      furthest = left;
      corners.set(from * vertices + to, corner);
    }
  };
  let end = paper.sheet.length / 2;
  pieces.forEach((onPanel, panel) => {
    const ring = panelCorners(paper, panel);
    ring.forEach((corner, k) => lay(ring, corner, ring[(k + 1) % ring.length]!));
    for (const { triangle } of onPanel) {
      lay(triangle, end, end + 1);
      lay(triangle, end + 1, end);
      end += 2;
    }
  });
  return (from, to) => corners.get(from * vertices + to) ?? -1;
}

/** The planes of a stacking: which panels lie in each, their layers, and which layer is over which. */
function stackingPlanes({ plane, layer, lead, orders }: FoldStacking): SpatialPlane[] {
  const planes = Array.from(lead, (): SpatialPlane => ({
    normal: [0, 0, 1],
    origin: [0, 0, 0],
    faces: [],
    groups: [],
    orders: [],
    witnesses: [],
  }));
  plane.forEach((p, panel) => {
    planes[p]!.faces.push(panel);
    planes[p]!.groups.push(layer[panel]!);
  });
  for (let k = 0; k < orders.length; k += 2) {
    planes[plane[orders[k]!]!]!.orders.push([orders[k]!, orders[k + 1]!]);
  }
  return planes;
}

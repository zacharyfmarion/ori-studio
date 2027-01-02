// When a fold is the paper's edge: decided per frame, by how far it is folded.
//
// A diagram draws a fold the paper has turned at as its edge, and the aux
// creases either side of it stop short of it (erode, D8). A fold that has
// barely moved is not an edge yet: it is drawn in the aux pen, as an existing
// crease is, and the aux creases run across it. It is still a fold, though:
// the paper bends along it rather than lying flat, so it runs to both its ends
// as every fold does, and erode, which stops a line lying on a face short of
// the outline, leaves it alone. So, given an angle: a mountain or valley fold
// folded to it is an edge, and one short of it is drawn in the aux pen; and
// the outline erode reads — the border and the folds — keeps only the folds
// folded to it. "To" allows half a degree (`foldEdgeCosine`), so a fold held
// at the angle is on one side of it in every renderer.
//
// How far a fold is folded is measured in the frame, as the angle between the
// two triangles that meet at its edge. A fold edge without two triangles has
// no angle to measure and counts as folded, as every fold did before there was
// an angle.
//
// A line is measured and eroded as the crease it is a piece of (`creaseRuns.ts`).
// A fold short of the angle is measured by the fold it is a piece of, as an aux
// crease is by its crease, and never retreats. An aux crease's run is found on
// the flat sheet, where every fold is an edge, so it ends at each fold it
// meets, and its ends there retreat only while that fold is past the angle.
// Across a fold short of it the crease is drawn on unbroken, but measured on
// each side of the fold: a stretch shorter than the shortest aux crease drawn,
// between two such folds close together or past one, is left out.
//
// The scene producer and the canvas-2D fallback read `foldEdgesInFrame`; the
// GPU edge pass uploads the same tables (`foldEdgeTexels`) and runs the same
// test in its vertex shader, so all three draw the same lines.
import type { VirtualVertices } from './auxOverlay.js';
import { CREASE_RUN_STRIDE, edgeCreaseRuns } from './creaseRuns.js';
import {
  EDGE_BOUNDARY_A,
  EDGE_BOUNDARY_B,
  edgeBoundaryFlags,
  type EdgeBoundaryTopology,
} from './edgeBoundary.js';
import { EDGE_CODE } from './edgeCodes.js';
import { edgeKey } from './geometry.js';

/** What the rule reads of a topology. */
export interface FoldEdgeTopology extends EdgeBoundaryTopology {
  /** Triangle vertex indices, 3 per triangle: what a fold's angle is measured between. */
  faceIndices: ArrayLike<number>;
  /** The ends of aux lines drawn on the paper, numbered past the nodes. */
  virtual?: VirtualVertices;
}

/** What a topology's folds and vertices are, for the per-frame test. Built once. */
export interface FoldEdgeTables {
  /** Per edge, its row among the folds ({@link foldRows}), or -1. */
  foldOf: Int32Array;
  /**
   * Per fold, 4 nodes: its edge's two ends, then the far corner of each
   * triangle beside it, -1 for a triangle it does not have.
   */
  quads: Int32Array;
  /** Per edge, the crease it is a piece of on the flat sheet (`edgeCreaseRuns`): what a frame redraws. */
  runs: Float32Array;
  /**
   * Per edge, 2: the vertices an aux edge's crease ends at, before its first
   * vertex and after its second (`auxRunEnds`; its own ends where that is
   * absent); -1 on every other edge.
   */
  creaseEnds: Int32Array;
  /**
   * Per vertex — the nodes, then the drawn-on aux lines' ends — 1 when it is
   * on the outline whatever the folds do: a border edge meets it, or it was
   * found on the outline in the flat sheet with no edge to say which.
   */
  always: Uint8Array;
  /** Per vertex, where its folds start in {@link lists}; one more entry than there are vertices. */
  listStart: Uint32Array;
  /**
   * Fold rows, vertex by vertex: the folds that put the vertex on the outline
   * once one of them is folded past the angle — the folds meeting a node, or
   * the fold a drawn-on line's end lies on.
   */
  lists: Int32Array;
}

/** Per edge, its row among the folds — the mountain and valley edges, in edge order — or -1. */
export function foldRows(edgeAssignments: ArrayLike<number>): Int32Array {
  const rows = new Int32Array(edgeAssignments.length).fill(-1);
  let row = 0;
  for (let edge = 0; edge < edgeAssignments.length; edge += 1) {
    const code = edgeAssignments[edge];
    if (code === EDGE_CODE.mountain || code === EDGE_CODE.valley) rows[edge] = row++;
  }
  return rows;
}

/**
 * The tables the per-frame test reads, from a topology, its erode flags
 * (`edgeBoundaryFlags`, the default) and the creases its edges are pieces of
 * (`edgeCreaseRuns`, the default).
 *
 * A vertex is on the outline where the flags say an aux line's end is, or the
 * runs an aux crease's, so the tables only say what each such end depends on:
 * a node by the edges meeting it; a drawn-on line's end by where it was placed
 * — on a node, which it follows, or on the side of a border or fold edge. An
 * end put on the outline that none of that explains is put on it for good, so
 * with every fold past the angle the frame's flags and runs are these.
 */
export function foldEdgeTables(
  topology: FoldEdgeTopology,
  flags: ArrayLike<number> = edgeBoundaryFlags(topology),
  runs: ArrayLike<number> = edgeCreaseRuns(topology)
): FoldEdgeTables {
  const edgeCount = topology.edgeAssignments.length;
  const virtual = topology.virtual;
  const nodes = virtual ? virtual.start : vertexBound(topology);
  const vertices = nodes + (virtual ? Math.floor(virtual.weights.length / 3) : 0);

  const foldOf = foldRows(topology.edgeAssignments);
  let foldCount = 0;
  for (const fold of foldOf) if (fold >= 0) foldCount += 1;
  const quads = new Int32Array(foldCount * 4).fill(-1);
  const outlineAt = new Map<number, number>();
  const folds: (number[] | undefined)[] = new Array(vertices);
  const always = new Uint8Array(vertices);
  for (let edge = 0; edge < edgeCount; edge += 1) {
    if (topology.edgeAssignments[edge]! > EDGE_CODE.valley) continue;
    const a = topology.edgeIndices[edge * 2]!;
    const b = topology.edgeIndices[edge * 2 + 1]!;
    outlineAt.set(edgeKey(a, b), edge);
    const fold = foldOf[edge]!;
    if (fold >= 0) {
      quads[fold * 4] = a;
      quads[fold * 4 + 1] = b;
    }
    for (const vertex of [a, b]) {
      if (vertex >= vertices) continue;
      if (fold < 0) always[vertex] = 1;
      else (folds[vertex] ??= []).push(fold);
    }
  }

  // Each fold's two triangles, by the far corner of each.
  const faces = topology.faceIndices;
  for (let corner = 0; corner + 2 < faces.length; corner += 3) {
    for (let side = 0; side < 3; side += 1) {
      const edge = outlineAt.get(edgeKey(faces[corner + side]!, faces[corner + ((side + 1) % 3)]!));
      const fold = edge === undefined ? -1 : foldOf[edge]!;
      if (fold < 0) continue;
      const far = faces[corner + ((side + 2) % 3)]!;
      if (quads[fold * 4 + 2]! < 0) quads[fold * 4 + 2] = far;
      else if (quads[fold * 4 + 3]! < 0) quads[fold * 4 + 3] = far;
    }
  }

  const onNode = (vertex: number, node: number) => {
    if (always[node] || !folds[node]?.length) always[vertex] = 1;
    else folds[vertex] = folds[node];
  };
  const onSide = (vertex: number, from: number, to: number) => {
    const edge = outlineAt.get(edgeKey(from, to));
    const fold = edge === undefined ? -1 : foldOf[edge]!;
    if (fold < 0) always[vertex] = 1;
    else folds[vertex] = [fold];
  };
  const depend = (vertex: number) => {
    if (vertex < 0 || vertex >= vertices) return;
    // A node is on the outline by the edges meeting it, which are listed
    // already, or by the flat sheet alone.
    if (vertex < nodes) {
      if (!always[vertex] && !folds[vertex]?.length) always[vertex] = 1;
      return;
    }
    const placed = placementOf(virtual!, vertex - nodes);
    if (placed.length === 1) onNode(vertex, placed[0]!);
    else if (placed.length === 2) onSide(vertex, placed[0]!, placed[1]!);
    else always[vertex] = 1;
  };
  const creaseEnds = new Int32Array(edgeCount * 2).fill(-1);
  const stated = topology.auxRunEnds;
  for (let edge = 0; edge < edgeCount; edge += 1) {
    if (topology.edgeAssignments[edge] !== EDGE_CODE.aux) continue;
    const a = topology.edgeIndices[edge * 2]!;
    const b = topology.edgeIndices[edge * 2 + 1]!;
    const own = flags[edge] ?? 0;
    if (own & EDGE_BOUNDARY_A) depend(a);
    if (own & EDGE_BOUNDARY_B) depend(b);
    const first = stated ? stated[edge * 2]! : a;
    const last = stated ? stated[edge * 2 + 1]! : b;
    creaseEnds[edge * 2] = first;
    creaseEnds[edge * 2 + 1] = last;
    const retreats = runs[edge * CREASE_RUN_STRIDE + 2] ?? 0;
    if (retreats & EDGE_BOUNDARY_A) depend(first);
    if (retreats & EDGE_BOUNDARY_B) depend(last);
  }

  const listStart = new Uint32Array(vertices + 1);
  let total = 0;
  for (let vertex = 0; vertex < vertices; vertex += 1) {
    listStart[vertex] = total;
    total += folds[vertex]?.length ?? 0;
  }
  listStart[vertices] = total;
  const lists = new Int32Array(total);
  for (let vertex = 0; vertex < vertices; vertex += 1) {
    const list = folds[vertex];
    if (list) lists.set(list, listStart[vertex]!);
  }
  return {
    foldOf,
    quads,
    runs: Float32Array.from(runs),
    creaseEnds,
    always,
    listStart,
    lists,
  };
}

/** One past the largest index the topology's triangles and edges name. */
function vertexBound(topology: FoldEdgeTopology): number {
  let bound = 0;
  for (let i = 0; i < topology.faceIndices.length; i += 1) {
    bound = Math.max(bound, topology.faceIndices[i]! + 1);
  }
  for (let i = 0; i < topology.edgeIndices.length; i += 1) {
    bound = Math.max(bound, topology.edgeIndices[i]! + 1);
  }
  return bound;
}

/** The nodes a drawn-on end's weight is on: one at a node, two on a side. */
function placementOf(virtual: VirtualVertices, end: number): number[] {
  const placed: number[] = [];
  for (let k = 0; k < 3; k += 1) {
    if (virtual.weights[end * 3 + k] !== 0) placed.push(virtual.nodes[end * 3 + k]!);
  }
  return placed;
}

/**
 * Whether fold `fold` is folded past the angle whose cosine is `cosine`, with
 * nodes at `positions` (3 each): the edge shader's `foldedPast`, line for line.
 *
 * The normals of the two triangles are taken about the fold's own edge, so
 * their angle is the fold's — 0 flat, 180° folded flat — and the fold is past
 * the angle when its cosine is below the angle's. Without two triangles, or
 * with one that has no area, it counts as folded.
 */
export function foldedPast(
  quads: ArrayLike<number>,
  fold: number,
  positions: ArrayLike<number>,
  cosine: number
): boolean {
  const a = quads[fold * 4]! * 3;
  const b = quads[fold * 4 + 1]! * 3;
  const c = quads[fold * 4 + 2]! * 3;
  const d = quads[fold * 4 + 3]! * 3;
  if (c < 0 || d < 0) return true;
  const ex = positions[b]! - positions[a]!;
  const ey = positions[b + 1]! - positions[a + 1]!;
  const ez = positions[b + 2]! - positions[a + 2]!;
  const n1 = crossWith(ex, ey, ez, positions, c, a);
  const n2 = crossWith(ex, ey, ez, positions, d, a);
  const scale = Math.hypot(n1[0], n1[1], n1[2]) * Math.hypot(n2[0], n2[1], n2[2]);
  if (!(scale > 0)) return true;
  return -(n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) < cosine * scale;
}

/** `e × (p - a)`, with `p` and `a` offsets into `positions`. */
function crossWith(
  ex: number,
  ey: number,
  ez: number,
  positions: ArrayLike<number>,
  p: number,
  a: number
): [number, number, number] {
  const ux = positions[p]! - positions[a]!;
  const uy = positions[p + 1]! - positions[a + 1]!;
  const uz = positions[p + 2]! - positions[a + 2]!;
  return [ey * uz - ez * uy, ez * ux - ex * uz, ex * uy - ey * ux];
}

/**
 * How far short of the angle a fold may be and still be folded to it. A fold
 * held at the angle — a 90° crease at rest, a 180° one half way — lands a
 * rounding either side of it, and the GPU's float32 and the scene's float64
 * would read the one fold differently; half a degree puts every such fold on
 * the folded side, in every renderer.
 */
const FOLD_EDGE_SLACK_DEGREES = 0.5;

/** The cosine the test compares against: a fold within the slack of `degrees` is folded to it. */
export function foldEdgeCosine(degrees: number): number {
  return Math.cos(((degrees - FOLD_EDGE_SLACK_DEGREES) * Math.PI) / 180);
}

/** What a frame draws each edge as. */
export interface FoldEdgeFrame {
  /** Per edge, its `EDGE_CODE` in this frame: a fold short of the angle is aux, for the aux pen. */
  codes: Uint8Array;
  /**
   * Per edge, which ends retreat under erode in this frame, as
   * `edgeBoundaryFlags` says them. A fold keeps its own, short of the angle too.
   */
  flags: Uint8Array;
  /**
   * Per edge, the crease it is a piece of in this frame, as `edgeCreaseRuns`
   * packs it: a fold's is the fold, which never retreats and by which one
   * short of the angle is measured; an aux crease's ends retreat where the
   * frame's outline still holds them.
   */
  runs: Float32Array;
}

/**
 * Each edge's code, erode ends and crease in a frame whose nodes are at
 * `positions` (3 each), a fold being an edge once it is folded to `degrees`
 * (within the slack of {@link foldEdgeCosine}).
 *
 * A fold past the angle is drawn as it always was. One short of it takes the
 * aux code, for the aux pen, and keeps a fold's ends: the paper bends along
 * it, so it does not stop short of the outline as a line lying on a face does.
 * An aux line's ends, and its crease's, retreat where the frame's outline
 * still holds them: always at a border, and at a fold only while that fold is
 * past the angle.
 */
export function foldEdgesInFrame(
  topology: FoldEdgeTopology,
  positions: ArrayLike<number>,
  degrees: number,
  flags: ArrayLike<number> = edgeBoundaryFlags(topology),
  tables: FoldEdgeTables = foldEdgeTables(topology, flags)
): FoldEdgeFrame {
  const cosine = foldEdgeCosine(degrees);
  const foldCount = tables.quads.length / 4;
  const past = new Uint8Array(foldCount);
  for (let fold = 0; fold < foldCount; fold += 1) {
    past[fold] = foldedPast(tables.quads, fold, positions, cosine) ? 1 : 0;
  }
  // Per vertex, 0 not yet asked, 1 on the outline, 2 not.
  const asked = new Uint8Array(tables.always.length);
  const onOutline = (vertex: number): boolean => {
    if (vertex < 0 || vertex >= asked.length) return false;
    if (asked[vertex] === 0) {
      let on = tables.always[vertex] === 1;
      for (let i = tables.listStart[vertex]!; !on && i < tables.listStart[vertex + 1]!; i += 1) {
        on = past[tables.lists[i]!] === 1;
      }
      asked[vertex] = on ? 1 : 2;
    }
    return asked[vertex] === 1;
  };

  // Of the ends `bits` names, `first` and `last`, those this frame's outline still holds.
  const held = (bits: number, first: number, last: number): number =>
    ((bits & EDGE_BOUNDARY_A) !== 0 && onOutline(first) ? EDGE_BOUNDARY_A : 0) |
    ((bits & EDGE_BOUNDARY_B) !== 0 && onOutline(last) ? EDGE_BOUNDARY_B : 0);

  const edgeCount = topology.edgeAssignments.length;
  const codes = new Uint8Array(edgeCount);
  const frameFlags = new Uint8Array(edgeCount);
  const runs = tables.runs.slice();
  for (let edge = 0; edge < edgeCount; edge += 1) {
    const code = topology.edgeAssignments[edge]!;
    const fold = tables.foldOf[edge] ?? -1;
    const shortOfAngle = fold >= 0 && past[fold] === 0;
    codes[edge] = shortOfAngle ? EDGE_CODE.aux : code;
    // Only an aux crease's ends depend on the frame; a fold keeps its own,
    // whatever its angle.
    if (code !== EDGE_CODE.aux) {
      frameFlags[edge] = flags[edge] ?? 0;
      continue;
    }
    frameFlags[edge] = held(
      flags[edge] ?? 0,
      topology.edgeIndices[edge * 2]!,
      topology.edgeIndices[edge * 2 + 1]!
    );
    const at = edge * CREASE_RUN_STRIDE + 2;
    runs[at] = held(runs[at]!, tables.creaseEnds[edge * 2]!, tables.creaseEnds[edge * 2 + 1]!);
  }
  return { codes, flags: frameFlags, runs };
}

/**
 * The tables as one RGBA32F texture the edge shader reads by row with
 * `texelFetch`, rows filled left to right and then down: a row per fold —
 * its four nodes — from row 0; a row per vertex — where its folds start, how
 * many, and whether it is always on the outline — from `vertexRow`; and a row
 * per entry of the fold lists from `listRow`. Indices are floats, exact to
 * 2^24. Null when there is no fold, and so nothing a frame could change.
 */
export function foldEdgeTexels(
  tables: FoldEdgeTables,
  maxWidth: number
): {
  data: Float32Array;
  width: number;
  height: number;
  vertexRow: number;
  listRow: number;
} | null {
  const foldCount = tables.quads.length / 4;
  if (foldCount === 0) return null;
  const vertices = tables.always.length;
  const vertexRow = foldCount;
  const listRow = vertexRow + vertices;
  const rows = listRow + tables.lists.length;
  const width = Math.max(1, Math.min(rows, maxWidth));
  const height = Math.ceil(rows / width);
  const data = new Float32Array(width * height * 4);
  data.set(tables.quads);
  for (let vertex = 0; vertex < vertices; vertex += 1) {
    const at = (vertexRow + vertex) * 4;
    data[at] = tables.listStart[vertex]!;
    data[at + 1] = tables.listStart[vertex + 1]! - tables.listStart[vertex]!;
    data[at + 2] = tables.always[vertex]!;
  }
  for (let i = 0; i < tables.lists.length; i += 1) data[(listRow + i) * 4] = tables.lists[i]!;
  return { data, width, height, vertexRow, listRow };
}

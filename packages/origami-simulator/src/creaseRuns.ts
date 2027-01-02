// The crease an aux line is a piece of, and whether it is long enough to draw.
//
// A crease reaches a renderer in pieces: a mesh holds one per triangle it
// crosses, a face's outline one per vertex on it. Two of a folded figure's
// rules are about the crease and not the piece. Erode pulls in the crease's
// ends (`edgeBoundary.ts` says which), and a crease too short to read as a line
// is not drawn at all. So each piece carries its run: how far the crease goes
// on past either end of it, and which of the crease's ends retreat. A fold a
// frame draws in the aux pen, short of the angle it is an edge at
// (`foldEdges.ts`), is measured as one, by the fold it is a piece of.
import { EDGE_CODE } from './edgeCodes.js';
import {
  EDGE_BOUNDARY_A,
  EDGE_BOUNDARY_B,
  edgeBoundaryFlags,
  type EdgeBoundaryTopology,
} from './edgeBoundary.js';

/**
 * The shortest aux crease a folded figure draws, as a share of the sheet's
 * side. A shorter one reads as a dot, not a line.
 */
export const MIN_AUX_CREASE = 0.0075;

/**
 * How much short of that, as a share of the sheet's side, a crease may fall and
 * still be drawn. One on a grid is often exactly that long, and each of its
 * pieces has to give the same answer when a stored picture has rounded them.
 */
const ROUNDED_OFF = 5e-5;

/** The least length an aux crease has to have to be drawn on a sheet `sheet` across. */
export function shortestAuxCrease(sheet: number): number {
  return (MIN_AUX_CREASE - ROUNDED_OFF) * sheet;
}

/**
 * Whether a folded figure draws an aux crease of `length`, whose `retreats`
 * ends each give up `erode`: whether what is left is a line. The crease's own
 * length, whatever part of it other paper covers; every length in one unit,
 * the drawing's.
 */
export function drawsAuxCrease(
  length: number,
  retreats: readonly [boolean, boolean],
  erode: number,
  sheet: number
): boolean {
  const pulled = erode * (Number(retreats[0]) + Number(retreats[1]));
  return length - pulled >= shortestAuxCrease(sheet);
}

/** The crease a piece belongs to, seen from the piece. */
export interface CreaseRun {
  /** How far the crease runs past the piece's first end, in lengths of the piece. */
  before: number;
  /** How far it runs past the piece's second end, in lengths of the piece. */
  after: number;
  /** Which of the crease's ends retreat under erode: the one before the piece, and the one after it. */
  onBoundary: [boolean, boolean];
}

/**
 * What a folded figure draws of an aux edge `length` long: the stretch
 * `[from, to]` of it, as parameters along it, or null for none. Each end of its
 * crease that retreats is pulled in by `erode`, and the edge keeps what that
 * leaves of its own span; an end nearer than the pull to one side of the edge
 * takes from the edge too. Nothing where the pull would turn the crease inside
 * out, or leaves one too short to draw ({@link drawsAuxCrease}).
 *
 * The edge shader (`EDGE_VERT`) states the same rule in GLSL.
 */
export function auxEdgeInk(
  length: number,
  { before, after, onBoundary: [first, last] }: CreaseRun,
  erode: number,
  sheet: number
): [number, number] | null {
  const crease = length * (1 + before + after);
  if (!drawsAuxCrease(crease, [first, last], erode, sheet)) return null;
  if (!(length > 0)) return null;
  if (!(erode > 0) || (!first && !last)) return [0, 1];
  if (erode >= crease / 2) return null;
  const from = first ? Math.min(1, Math.max(0, erode / length - before)) : 0;
  const to = last ? 1 - Math.min(1, Math.max(0, erode / length - after)) : 1;
  return from < to ? [from, to] : null;
}

/** A run read from the piece's other end. */
export function reversedRun({ before, after, onBoundary: [first, last] }: CreaseRun): CreaseRun {
  return { before: after, after: before, onBoundary: [last, first] };
}

/**
 * The run seen from the stretch of its piece between `from` and `to`, as
 * parameters along the piece: read backwards when `to` comes first. A stretch
 * of no length has nothing to measure the run by, and is one of its own.
 */
export function runOver(run: CreaseRun, from: number, to: number): CreaseRun {
  if (to < from) return runOver(reversedRun(run), 1 - from, 1 - to);
  const span = to - from;
  if (!(span > 0)) return { before: 0, after: 0, onBoundary: [false, false] };
  return {
    before: (from + run.before) / span,
    after: (1 - to + run.after) / span,
    onBoundary: run.onBoundary,
  };
}

/** Where a crease graph's vertex is: on a plane, or in space. */
export interface RunPoint {
  x: number;
  y: number;
  z?: number;
}

/** An edge of a crease graph: its vertices, where they are, and whether it is a crease that erodes. */
export interface RunGraphEdge {
  u: number;
  v: number;
  /** Where `u` is. */
  from: RunPoint;
  /** Where `v` is. */
  to: RunPoint;
  /** A crease runs are made of; every other edge only bounds them. */
  joins: boolean;
}

/**
 * Per edge of a crease graph, the run it is a piece of, read in its own
 * direction (`u` to `v`); null for an edge that `joins` nothing. A run goes
 * on through a vertex where it does not `retreat`, to the next joining edge
 * that carries straight on — one lies on the far side of every crossing — and
 * stops at a vertex where it retreats, or where nothing carries it on. Every
 * point of a run is placed in one frame, which is the caller's to promise:
 * the sheet's, or a layer's.
 */
export function creaseRuns(
  edges: readonly RunGraphEdge[],
  retreats: (vertex: number) => boolean,
  epsilon: number
): (CreaseRun | null)[] {
  return graphCreases(edges, retreats, epsilon).runs;
}

/**
 * Per edge of a crease graph, the vertices the run it is a piece of ends at,
 * read in its own direction: the end before `u`, then the one after `v`; null
 * for an edge that `joins` nothing. The runs are {@link creaseRuns}'.
 */
export function creaseRunEnds(
  edges: readonly RunGraphEdge[],
  retreats: (vertex: number) => boolean,
  epsilon: number
): ([number, number] | null)[] {
  return graphCreases(edges, retreats, epsilon).ends;
}

/** {@link creaseRuns} and {@link creaseRunEnds} from one walk of the graph. */
function graphCreases(
  edges: readonly RunGraphEdge[],
  retreats: (vertex: number) => boolean,
  epsilon: number
): { runs: (CreaseRun | null)[]; ends: ([number, number] | null)[] } {
  const runs: (CreaseRun | null)[] = edges.map(() => null);
  const ends: ([number, number] | null)[] = edges.map(() => null);
  for (const {
    pieces,
    ends: [first, last],
  } of runChains(edges, retreats, epsilon)) {
    const lengths = pieces.map(({ id }) => distance(edges[id]!.from, edges[id]!.to));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const retreating: [boolean, boolean] = [retreats(first), retreats(last)];
    let along = 0;
    pieces.forEach(({ id: piece, from: entered }, k) => {
      const length = lengths[k]!;
      const run: CreaseRun =
        length > 0
          ? {
              before: along / length,
              after: (total - along - length) / length,
              onBoundary: retreating,
            }
          : { before: 0, after: 0, onBoundary: [false, false] };
      along += length;
      // In the edge's own direction, `u` to `v`.
      const forward = entered === edges[piece]!.u;
      runs[piece] = forward ? run : reversedRun(run);
      ends[piece] = forward ? [first, last] : [last, first];
    });
  }
  return { runs, ends };
}

/** A run as {@link runChains} walks it. */
interface RunChain {
  /** Its edges in order, each with the vertex the run enters it by. */
  pieces: Array<{ id: number; from: number }>;
  /** The vertex it starts at, and the one it ends at. */
  ends: [number, number];
}

/** The runs of a crease graph, each walked from its first edge to its last: see {@link creaseRuns}. */
function runChains(
  edges: readonly RunGraphEdge[],
  retreats: (vertex: number) => boolean,
  epsilon: number
): RunChain[] {
  const at = new Map<number, number[]>();
  edges.forEach((edge, id) => {
    if (!edge.joins) return;
    for (const vertex of [edge.u, edge.v]) {
      const here = at.get(vertex);
      if (here) here.push(id);
      else at.set(vertex, [id]);
    }
  });
  const position = (id: number, vertex: number): RunPoint =>
    edges[id]!.u === vertex ? edges[id]!.from : edges[id]!.to;
  const far = (id: number, vertex: number): number =>
    edges[id]!.u === vertex ? edges[id]!.v : edges[id]!.u;
  // The joining edge that carries `id` on straight through `vertex`, if one does.
  const onward = (id: number, vertex: number): number | undefined => {
    if (retreats(vertex)) return undefined;
    const here = position(id, vertex);
    const back = position(id, far(id, vertex));
    return (at.get(vertex) ?? []).find(
      (other) => other !== id && carriesOn(back, here, position(other, far(other, vertex)), epsilon)
    );
  };

  const chains: RunChain[] = [];
  const walked = new Uint8Array(edges.length);
  edges.forEach((edge, start) => {
    if (!edge.joins || walked[start]) return;
    // Each edge with the vertex the run enters it by: from this one back to
    // the run's first, then on to its last. A long edge can carry on into a
    // short one that does not carry on into it, its own far end being further
    // off, so the way back is kept, not walked again. A straight run never
    // closes, and the bounds say so.
    const chain: Array<{ id: number; from: number }> = [{ id: start, from: edge.u }];
    while (chain.length < edges.length) {
      const { id, from } = chain[0]!;
      const next = onward(id, from);
      if (next === undefined || next === start) break;
      chain.unshift({ id: next, from: far(next, from) });
    }
    const first = chain[0]!.id;
    while (chain.length < edges.length) {
      const { id, from } = chain[chain.length - 1]!;
      const exit = far(id, from);
      const next = onward(id, exit);
      if (next === undefined || next === first) break;
      chain.push({ id: next, from: exit });
    }
    for (const { id } of chain) walked[id] = 1;
    const last = chain[chain.length - 1]!;
    chains.push({ pieces: chain, ends: [chain[0]!.from, far(last.id, last.from)] });
  });
  return chains;
}

function distance(a: RunPoint, b: RunPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0));
}

/** Whether `here` to `next` goes on along the line from `back` to `here`, `next` within `epsilon` of it. */
function carriesOn(back: RunPoint, here: RunPoint, next: RunPoint, epsilon: number): boolean {
  const [dx, dy, dz] = [here.x - back.x, here.y - back.y, (here.z ?? 0) - (back.z ?? 0)];
  const [ox, oy, oz] = [next.x - here.x, next.y - here.y, (next.z ?? 0) - (here.z ?? 0)];
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0) || !(ox * dx + oy * dy + oz * dz > 0)) return false;
  const off = Math.hypot(dy * oz - dz * oy, dz * ox - dx * oz, dx * oy - dy * ox) / length;
  return off <= epsilon;
}

/**
 * How many numbers a mesh keeps per edge for the crease it is a piece of:
 * {@link CreaseRun.before}, {@link CreaseRun.after}, and which of the crease's
 * ends retreat, as {@link EDGE_BOUNDARY_A} for the one before the edge's first
 * vertex and {@link EDGE_BOUNDARY_B} for the one after its second.
 */
export const CREASE_RUN_STRIDE = 3;

/**
 * A run per edge packed as {@link EdgeBoundaryTopology.auxRuns} and
 * {@link EdgeBoundaryTopology.foldRuns} keep them, null for an edge that is a
 * piece of none; undefined when none is.
 */
export function packCreaseRuns(runs: readonly (CreaseRun | null)[]): Float32Array | undefined {
  if (!runs.some((run) => run)) return undefined;
  const packed = new Float32Array(runs.length * CREASE_RUN_STRIDE);
  runs.forEach((run, edge) => {
    if (!run) return;
    const [first, last] = run.onBoundary;
    packed.set(
      [run.before, run.after, (first ? EDGE_BOUNDARY_A : 0) | (last ? EDGE_BOUNDARY_B : 0)],
      edge * CREASE_RUN_STRIDE
    );
  });
  return packed;
}

/** The run {@link packCreaseRuns} packed as edge `edge`'s. */
export function creaseRunAt(runs: ArrayLike<number>, edge: number): CreaseRun {
  const at = edge * CREASE_RUN_STRIDE;
  const flags = runs[at + 2]!;
  return {
    before: runs[at]!,
    after: runs[at + 1]!,
    onBoundary: [(flags & EDGE_BOUNDARY_A) !== 0, (flags & EDGE_BOUNDARY_B) !== 0],
  };
}

/**
 * Per edge of a mesh, the crease it is a piece of, {@link CREASE_RUN_STRIDE}
 * numbers each: what every renderer of the mesh erodes and measures by. An aux
 * edge's is what the topology states (`auxRuns`); stated none, each is a crease
 * of its own. A fold's is the fold it is a piece of (`foldRuns`), which never
 * retreats: what a frame that draws a fold short of an angle in the aux pen
 * measures it by. Every other edge ends where it ends and never retreats.
 */
export function edgeCreaseRuns(topology: EdgeBoundaryTopology, vertexCount?: number): Float32Array {
  const edgeCount = topology.edgeAssignments.length;
  const runs = new Float32Array(edgeCount * CREASE_RUN_STRIDE);
  const stated = topology.auxRuns;
  const folds = topology.foldRuns;
  let flags: Uint8Array | undefined;
  for (let edge = 0; edge < edgeCount; edge += 1) {
    const code = topology.edgeAssignments[edge];
    const at = edge * CREASE_RUN_STRIDE;
    if (code === EDGE_CODE.mountain || code === EDGE_CODE.valley) {
      if (folds) [runs[at], runs[at + 1]] = [folds[at]!, folds[at + 1]!];
      continue;
    }
    if (code !== EDGE_CODE.aux) continue;
    if (stated) for (let i = 0; i < CREASE_RUN_STRIDE; i += 1) runs[at + i] = stated[at + i]!;
    else runs[at + 2] = (flags ??= edgeBoundaryFlags(topology, vertexCount))[edge]!;
  }
  return runs;
}

/** How near the line it carries on a piece's far end lies, as a share of the sheet's extent. */
export const CREASE_STRAIGHT_RELATIVE = 1e-5;

/**
 * The runs of a mesh's aux edges, found on the flat sheet, for
 * {@link EdgeBoundaryTopology.auxRuns}: edges that share a vertex where no
 * outline runs and lie on one line are one crease. Undefined when the mesh has
 * no aux edge.
 *
 * `positions` are the flat sheet's, 3 per vertex; `tolerance` is in their units.
 */
export function meshCreaseRuns(
  topology: EdgeBoundaryTopology,
  positions: ArrayLike<number>,
  tolerance: number
): Float32Array | undefined {
  return meshAuxCreases(topology, positions, tolerance)?.runs;
}

/**
 * The creases a mesh's aux edges are pieces of, as {@link meshCreaseRuns}
 * finds them, from one walk: each edge's run, for
 * {@link EdgeBoundaryTopology.auxRuns}, and, 2 per edge, the vertices its
 * crease ends at, before the edge's first vertex and after its second, for
 * {@link EdgeBoundaryTopology.auxRunEnds} (-1 on every other edge). Undefined
 * when the mesh has no aux edge.
 */
export function meshAuxCreases(
  topology: EdgeBoundaryTopology,
  positions: ArrayLike<number>,
  tolerance: number
): { runs: Float32Array; ends: Int32Array } | undefined {
  const graph = auxRunGraph(topology, positions);
  if (!graph) return undefined;
  const edgeCount = topology.edgeAssignments.length;
  const runs = new Array<CreaseRun | null>(edgeCount).fill(null);
  const ends = new Int32Array(edgeCount * 2).fill(-1);
  const found = graphCreases(graph.edges, graph.retreats, tolerance);
  graph.ids.forEach((edge, i) => {
    runs[edge] = found.runs[i]!;
    const pair = found.ends[i];
    if (pair) ends.set(pair, edge * 2);
  });
  const packed = packCreaseRuns(runs);
  return packed ? { runs: packed, ends } : undefined;
}

/**
 * The folds a mesh's mountain and valley edges are pieces of, found on the
 * flat sheet, for {@link EdgeBoundaryTopology.foldRuns}: fold edges that share
 * a vertex and lie on one line are one fold, whichever way each is folded. A
 * fold never retreats. Undefined when the mesh has no fold.
 *
 * `positions` are the flat sheet's, 3 per vertex; `tolerance` is in their units.
 */
export function meshFoldRuns(
  topology: EdgeBoundaryTopology,
  positions: ArrayLike<number>,
  tolerance: number
): Float32Array | undefined {
  const graph = runGraph(
    topology,
    positions,
    (code) => code === EDGE_CODE.mountain || code === EDGE_CODE.valley
  );
  if (!graph) return undefined;
  const runs = new Array<CreaseRun | null>(topology.edgeAssignments.length).fill(null);
  creaseRuns(graph.edges, () => false, tolerance).forEach((run, i) => {
    runs[graph.ids[i]!] = run;
  });
  return packCreaseRuns(runs);
}

/** A mesh's edges of one kind as a crease graph on the flat sheet: each graph edge's mesh edge, and the graph. */
function runGraph(
  topology: EdgeBoundaryTopology,
  positions: ArrayLike<number>,
  kind: (code: number) => boolean
): { ids: number[]; edges: RunGraphEdge[] } | undefined {
  const ids: number[] = [];
  for (let edge = 0; edge < topology.edgeAssignments.length; edge += 1) {
    if (kind(topology.edgeAssignments[edge]!)) ids.push(edge);
  }
  if (ids.length === 0) return undefined;
  const at = (vertex: number): RunPoint => ({
    x: positions[vertex * 3]!,
    y: positions[vertex * 3 + 1]!,
    z: positions[vertex * 3 + 2]!,
  });
  const edges = ids.map((edge): RunGraphEdge => {
    const u = topology.edgeIndices[edge * 2]!;
    const v = topology.edgeIndices[edge * 2 + 1]!;
    return { u, v, from: at(u), to: at(v), joins: true };
  });
  return { ids, edges };
}

/** A mesh's aux edges as a crease graph, and where a crease of them retreats: where the flat sheet's outline holds an end of one. */
function auxRunGraph(
  topology: EdgeBoundaryTopology,
  positions: ArrayLike<number>
): { ids: number[]; edges: RunGraphEdge[]; retreats: (vertex: number) => boolean } | undefined {
  const graph = runGraph(topology, positions, (code) => code === EDGE_CODE.aux);
  if (!graph) return undefined;
  const flags = edgeBoundaryFlags(topology, Math.floor(positions.length / 3));
  const onOutline = new Set<number>();
  graph.edges.forEach(({ u, v }, i) => {
    const edge = graph.ids[i]!;
    if (flags[edge]! & EDGE_BOUNDARY_A) onOutline.add(u);
    if (flags[edge]! & EDGE_BOUNDARY_B) onOutline.add(v);
  });
  return { ...graph, retreats: (vertex) => onOutline.has(vertex) };
}

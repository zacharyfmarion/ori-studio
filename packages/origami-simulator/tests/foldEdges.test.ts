import { describe, expect, it } from 'vitest';
import { AUX_LINES_KEY, type AuxLine } from '../src/auxOverlay.js';
import { EDGE_BOUNDARY_A, EDGE_BOUNDARY_B, edgeBoundaryFlags } from '../src/edgeBoundary.js';
import { EDGE_CODE } from '../src/edgeCodes.js';
import {
  foldEdgeCosine,
  foldEdgeTables,
  foldEdgeTexels,
  foldEdgesInFrame,
  foldRows,
} from '../src/foldEdges.js';
import { meshToPaperScene, type PaperLineItem } from '../src/paperScene.js';
import { prepareFoldModel } from '../src/prepare.js';
import { cameraUniforms } from '../src/webgl/camera.js';
import { meshTopologyFor, type MeshTopology } from '../src/webgl/meshRenderer.js';
import type { FoldDocument } from '../src/types.js';

/**
 * A fold is the paper's edge only once it is folded past an angle: short of
 * it, it is drawn in the aux pen, still to both its ends, and the outline
 * erode reads keeps only the folds past it.
 */

/** A unit square with a valley along its diagonal (0,0)-(1,1): two triangles. */
function square(lines: AuxLine[] = []): FoldDocument {
  return {
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'V'],
    edges_foldAngle: [null, null, null, null, 180],
    faces_vertices: [
      [0, 1, 2],
      [0, 2, 3],
    ],
    ...(lines.length ? { [AUX_LINES_KEY]: lines } : {}),
  };
}

const DIAGONAL = 4;

/**
 * The square with an aux line from its bottom edge to its left edge, which
 * crosses the fold at (0.25, 0.25): two cuts, joined on the fold. And the flat
 * sheet, lifted to [x, 0, -y].
 */
function crossedSquare(): { topology: MeshTopology; flat: Float32Array } {
  const prepared = prepareFoldModel(
    square([
      [
        [0.5, 0],
        [0, 0.5],
      ],
    ]),
    { auxLines: true }
  );
  return {
    topology: meshTopologyFor(prepared),
    flat: prepared.originalPositions,
  };
}

/** The flat sheet with node 3's triangle turned `degrees` about the diagonal. */
function folded(flat: Float32Array, degrees: number): Float32Array {
  const out = flat.slice();
  const angle = (degrees * Math.PI) / 180;
  const k = [1 / Math.SQRT2, 0, -1 / Math.SQRT2];
  const v = [flat[9]! - flat[0]!, flat[10]! - flat[1]!, flat[11]! - flat[2]!];
  const kv = k[0]! * v[0]! + k[1]! * v[1]! + k[2]! * v[2]!;
  const cross = [
    k[1]! * v[2]! - k[2]! * v[1]!,
    k[2]! * v[0]! - k[0]! * v[2]!,
    k[0]! * v[1]! - k[1]! * v[0]!,
  ];
  for (let axis = 0; axis < 3; axis += 1) {
    out[9 + axis] =
      flat[axis]! +
      v[axis]! * Math.cos(angle) +
      cross[axis]! * Math.sin(angle) +
      k[axis]! * kv * (1 - Math.cos(angle));
  }
  return out;
}

/** The two cuts of the drawn-on line: the mesh's edges are its first five. */
const CUTS = [5, 6];

/** A cut's end on the fold, as a bit: the end its two cuts share. */
function jointBit(topology: MeshTopology, cut: number): number {
  const other = CUTS.find((piece) => piece !== cut)!;
  const ends = [topology.edgeIndices[other * 2], topology.edgeIndices[other * 2 + 1]];
  return ends.includes(topology.edgeIndices[cut * 2]) ? EDGE_BOUNDARY_A : EDGE_BOUNDARY_B;
}

describe('foldEdgesInFrame', () => {
  it('measures a fold by the angle between its two triangles', () => {
    const { topology, flat } = crossedSquare();
    for (const [degrees, past] of [
      [0, false],
      [60, false],
      [89, false],
      [91, true],
      [150, true],
      [179, true],
    ] as const) {
      const frame = foldEdgesInFrame(topology, folded(flat, degrees), 90);
      expect(frame.codes[DIAGONAL], `${degrees}°`).toBe(past ? EDGE_CODE.valley : EDGE_CODE.aux);
    }
  });

  it('reads a fold held at the angle as folded to it, whichever way rounding puts it', () => {
    // A 90° crease at rest, or a 180° one half way: float32 on the GPU and
    // float64 in the scene would otherwise split the one fold between them.
    const { topology, flat } = crossedSquare();
    for (const degrees of [90 - 1e-4, 90, 90 + 1e-4, 89.6]) {
      const frame = foldEdgesInFrame(topology, folded(flat, degrees), 90);
      expect(frame.codes[DIAGONAL], `${degrees}°`).toBe(EDGE_CODE.valley);
    }
    const short = foldEdgesInFrame(topology, folded(flat, 89.4), 90);
    expect(short.codes[DIAGONAL]).toBe(EDGE_CODE.aux);
  });

  it('is the erode rule as it was, once every fold is past the angle', () => {
    const { topology, flat } = crossedSquare();
    const frame = foldEdgesInFrame(topology, folded(flat, 150), 90);
    expect(Array.from(frame.codes)).toEqual(Array.from(topology.edgeAssignments));
    expect(Array.from(frame.flags)).toEqual(Array.from(edgeBoundaryFlags(topology)));
  });

  it('runs an aux line across a fold short of the angle, and stops it at one past it', () => {
    const { topology, flat } = crossedSquare();
    const everyFold = edgeBoundaryFlags(topology);
    const shallow = foldEdgesInFrame(topology, folded(flat, 30), 90);
    const deep = foldEdgesInFrame(topology, folded(flat, 150), 90);
    for (const cut of CUTS) {
      const joint = jointBit(topology, cut);
      const border = joint === EDGE_BOUNDARY_A ? EDGE_BOUNDARY_B : EDGE_BOUNDARY_A;
      // With every fold an edge, both ends stop short: one at the paper's
      // edge, one at the fold.
      expect(everyFold[cut]).toBe(joint | border);
      expect(deep.flags[cut]).toBe(joint | border);
      // Short of the angle the fold is no edge: only the paper's edge stops it.
      expect(shallow.flags[cut]).toBe(border);
    }
  });

  it('draws a fold short of the angle in the aux pen, to both its ends', () => {
    const { topology, flat } = crossedSquare();
    const shallow = foldEdgesInFrame(topology, folded(flat, 30), 90);
    expect(shallow.codes[DIAGONAL]).toBe(EDGE_CODE.aux);
    // Both its ends are corners of the square, on the paper's edge, and it
    // still reaches them: the paper bends along it, so it does not stop short
    // as a line lying on a face does.
    expect(shallow.flags[DIAGONAL]).toBe(0);
    // The paper's own edge is drawn as it always is.
    for (let border = 0; border < 4; border += 1) {
      expect(shallow.codes[border]).toBe(EDGE_CODE.border);
      expect(shallow.flags[border]).toBe(0);
    }
  });

  it('counts a fold without two triangles as folded', () => {
    const { topology } = crossedSquare();
    const halfOnly: MeshTopology = { ...topology, faceIndices: topology.faceIndices.slice(0, 3) };
    const tables = foldEdgeTables(halfOnly);
    const fold = tables.foldOf[DIAGONAL]!;
    expect(Array.from(tables.quads.slice(fold * 4 + 2, fold * 4 + 4))).toContain(-1);
    const { flat } = crossedSquare();
    expect(foldEdgesInFrame(halfOnly, flat, 90).codes[DIAGONAL]).toBe(EDGE_CODE.valley);
  });
});

describe('foldEdgeTables', () => {
  it('numbers the mountain and valley edges in edge order', () => {
    const rows = foldRows([
      EDGE_CODE.border,
      EDGE_CODE.valley,
      EDGE_CODE.aux,
      EDGE_CODE.mountain,
      EDGE_CODE.facet,
    ]);
    expect(Array.from(rows)).toEqual([-1, 0, -1, 1, -1]);
  });

  it('places a drawn-on end on the fold under it, and a node on the edges meeting it', () => {
    const { topology } = crossedSquare();
    const tables = foldEdgeTables(topology);
    const fold = tables.foldOf[DIAGONAL]!;
    const joint =
      jointBit(topology, CUTS[0]!) === EDGE_BOUNDARY_A
        ? topology.edgeIndices[CUTS[0]! * 2]!
        : topology.edgeIndices[CUTS[0]! * 2 + 1]!;
    const listOf = (vertex: number) =>
      Array.from(tables.lists.slice(tables.listStart[vertex], tables.listStart[vertex + 1]));
    expect(tables.always[joint]).toBe(0);
    expect(listOf(joint)).toEqual([fold]);
    // The square's corners: a border meets each.
    for (const corner of [0, 1, 2, 3]) expect(tables.always[corner]).toBe(1);
  });
});

/**
 * The table the edge shader reads, read here as the shader reads it: a fold's
 * row, a vertex's row and its list. The shader's test is `foldedPast` and
 * `onOutline` over those rows, so this pins that they carry the rule.
 */
describe('foldEdgeTexels', () => {
  function shaderOnOutline(
    texels: NonNullable<ReturnType<typeof foldEdgeTexels>>,
    positions: Float32Array,
    cosine: number,
    vertex: number
  ): boolean {
    const row = (at: number) => texels.data.slice(at * 4, at * 4 + 4);
    const past = (fold: number) => {
      const [a, b, c, d] = Array.from(row(fold));
      if (c! < 0 || d! < 0) return true;
      const p = (node: number) => [0, 1, 2].map((axis) => positions[node * 3 + axis]!);
      const [pa, pb, pc, pd] = [p(a!), p(b!), p(c!), p(d!)];
      const e = pb!.map((value, axis) => value - pa![axis]!);
      const crossOf = (q: number[]) => {
        const u = q.map((value, axis) => value - pa![axis]!);
        return [
          e[1]! * u[2]! - e[2]! * u[1]!,
          e[2]! * u[0]! - e[0]! * u[2]!,
          e[0]! * u[1]! - e[1]! * u[0]!,
        ];
      };
      const n1 = crossOf(pc!);
      const n2 = crossOf(pd!);
      const scale = Math.hypot(...n1) * Math.hypot(...n2);
      return -(n1[0]! * n2[0]! + n1[1]! * n2[1]! + n1[2]! * n2[2]!) < cosine * scale;
    };
    const [start, count, always] = Array.from(row(texels.vertexRow + vertex));
    if (always! > 0.5) return true;
    for (let i = 0; i < count!; i += 1) {
      if (past(row(texels.listRow + start! + i)[0]!)) return true;
    }
    return false;
  }

  it('carries what the frame reads, row for row', () => {
    const { topology, flat } = crossedSquare();
    const tables = foldEdgeTables(topology);
    const texels = foldEdgeTexels(tables, 4)!;
    expect(texels.width).toBe(4);
    const vertices = tables.always.length;
    const own = edgeBoundaryFlags(topology);
    for (const degrees of [30, 150]) {
      const positions = folded(flat, degrees);
      const frame = foldEdgesInFrame(topology, positions, 90);
      for (let edge = 0; edge < topology.edgeAssignments.length; edge += 1) {
        // A fold keeps its own ends at any angle, as the shader keeps its
        // shrink; the shader asks the outline only about an aux crease's.
        if (topology.edgeAssignments[edge] !== EDGE_CODE.aux) {
          expect(frame.flags[edge], `edge ${edge} at ${degrees}°`).toBe(own[edge]);
          continue;
        }
        const ends = own[edge]!;
        const read = [EDGE_BOUNDARY_A, EDGE_BOUNDARY_B].reduce((flags, bit, end) => {
          const vertex = topology.edgeIndices[edge * 2 + end]!;
          return (ends & bit) !== 0 &&
            vertex < vertices &&
            shaderOnOutline(texels, positions, foldEdgeCosine(90), vertex)
            ? flags | bit
            : flags;
        }, 0);
        expect(read, `edge ${edge} at ${degrees}°`).toBe(frame.flags[edge]);
      }
    }
  });

  it('is nothing for a mesh with no fold, which no angle changes', () => {
    const flatOnly = prepareFoldModel(
      { ...square(), edges_assignment: ['B', 'B', 'B', 'B', 'F'] },
      { auxLines: true }
    );
    expect(foldEdgeTexels(foldEdgeTables(meshTopologyFor(flatOnly)), 64)).toBeNull();
  });
});

describe('a scene that draws a fold as one only past an angle', () => {
  const camera = cameraUniforms({ yaw: 0, pitch: 0, zoom: 1 }, [0.5, 0, -0.5], 1, 400, 400);
  const linesOf = (positions: Float32Array, foldEdgeAngle?: number) => {
    const { topology } = crossedSquare();
    return meshToPaperScene(positions, topology, camera, {
      sheet: 1,
      markHidden: false,
      ...(foldEdgeAngle === undefined ? {} : { foldEdgeAngle }),
    }).items.filter((item): item is PaperLineItem => item.kind === 'line');
  };

  it('draws a barely folded fold as an aux line, and a deep one as a fold', () => {
    const { flat } = crossedSquare();
    const roles = (degrees: number, angle?: number) =>
      linesOf(folded(flat, degrees), angle).map((line) => line.role);
    expect(roles(20, 90).filter((role) => role === 'valley')).toHaveLength(0);
    expect(roles(20, 90).filter((role) => role === 'aux')).toHaveLength(3);
    expect(roles(160, 90).filter((role) => role === 'valley')).toHaveLength(1);
    // Without the angle, a fold is one however little it is folded.
    expect(roles(20).filter((role) => role === 'valley')).toHaveLength(1);
  });

  it('keeps the drawn-on line whole across a fold short of the angle', () => {
    const { flat } = crossedSquare();
    const onFold = (degrees: number, angle?: number) =>
      linesOf(folded(flat, degrees), angle)
        .filter((line) => line.role === 'aux' && line.onBoundary.some(Boolean))
        .map((line) => line.onBoundary.filter(Boolean).length);
    // Each cut stops at the paper's edge and at the fold, with every fold an edge…
    expect(onFold(20)).toEqual([2, 2]);
    // …and only at the paper's edge while the fold is short of the angle.
    expect(onFold(20, 90)).toEqual([1, 1]);
  });

  it('draws a fold short of the angle to both its ends', () => {
    const { flat } = crossedSquare();
    const ends = linesOf(folded(flat, 20), 90)
      .filter((line) => line.role === 'aux')
      .map((line) => line.onBoundary.filter(Boolean).length)
      .sort();
    // The two cuts stop short at the paper's edge. The fold, in the aux pen
    // now, runs corner to corner: the paper bends along it.
    expect(ends).toEqual([0, 1, 1]);
  });
});

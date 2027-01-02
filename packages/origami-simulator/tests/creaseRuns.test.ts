import { describe, expect, it } from 'vitest';
import { EDGE_CODE } from '../src/edgeCodes.js';
import { EDGE_BOUNDARY_A, EDGE_BOUNDARY_B } from '../src/edgeBoundary.js';
import {
  MIN_AUX_CREASE,
  auxEdgeInk,
  creaseRunAt,
  creaseRunEnds,
  creaseRuns,
  drawsAuxCrease,
  edgeCreaseRuns,
  meshAuxCreases,
  meshCreaseRuns,
  meshFoldRuns,
  packCreaseRuns,
  reversedRun,
  runOver,
  type CreaseRun,
  type RunGraphEdge,
} from '../src/creaseRuns.js';

/** A sheet 1000 across, so the shortest crease drawn is 7.5. */
const SHEET = 1000;
const ALONE: CreaseRun = { before: 0, after: 0, onBoundary: [false, false] };

describe('drawsAuxCrease', () => {
  it('draws a crease from three quarters of a percent of the sheet up', () => {
    expect(MIN_AUX_CREASE).toBe(0.0075);
    expect(drawsAuxCrease(7.5, [false, false], 0, SHEET)).toBe(true);
    expect(drawsAuxCrease(7.4, [false, false], 0, SHEET)).toBe(false);
  });

  it('draws one of just that length however its ends were rounded', () => {
    // An eightieth of the sheet, less one gap of half a percent.
    for (const rounded of [12.5, 12.48, 12.46]) {
      expect(drawsAuxCrease(rounded, [true, false], 5, SHEET)).toBe(true);
    }
  });

  it('measures what is left once the ends that retreat have', () => {
    expect(drawsAuxCrease(17, [true, true], 5, SHEET)).toBe(false);
    expect(drawsAuxCrease(17, [true, false], 5, SHEET)).toBe(true);
    expect(drawsAuxCrease(17, [false, false], 5, SHEET)).toBe(true);
  });
});

describe('auxEdgeInk', () => {
  it('pulls a crease that is one edge in at the ends that retreat', () => {
    expect(auxEdgeInk(100, ALONE, 5, SHEET)).toEqual([0, 1]);
    expect(auxEdgeInk(100, { ...ALONE, onBoundary: [true, false] }, 5, SHEET)).toEqual([0.05, 1]);
    expect(auxEdgeInk(100, { ...ALONE, onBoundary: [true, true] }, 5, SHEET)).toEqual([0.05, 0.95]);
  });

  it('draws nothing of a crease too short to read as a line, with or without a gap', () => {
    expect(auxEdgeInk(7, ALONE, 0, SHEET)).toBeNull();
    // 2 long between its gaps: more than nothing, and still a dot.
    expect(auxEdgeInk(12, { ...ALONE, onBoundary: [true, true] }, 5, SHEET)).toBeNull();
  });

  it('keeps every piece of a long crease, however short the piece', () => {
    // 0.1 long, in the middle of a crease of 40.
    const piece: CreaseRun = { before: 199, after: 200, onBoundary: [true, true] };
    expect(auxEdgeInk(0.1, piece, 5, SHEET)).toEqual([0, 1]);
  });

  it('drops every piece of a short crease', () => {
    // Halves of a crease of 7.
    expect(auxEdgeInk(3.5, { ...ALONE, after: 1 }, 0, SHEET)).toBeNull();
    expect(auxEdgeInk(3.5, { ...ALONE, before: 1 }, 0, SHEET)).toBeNull();
  });

  it('takes the pull of an end past the edge out of the edge too, as far as it reaches', () => {
    const near: CreaseRun = { before: 0.2, after: 5, onBoundary: [true, true] };
    // The crease ends 2 before the edge, and gives up 5: 3 of the edge's 10.
    expect(auxEdgeInk(10, near, 5, SHEET)).toEqual([0.3, 1]);
    expect(auxEdgeInk(10, reversedRun(near), 5, SHEET)).toEqual([0, 0.7]);
    // All of an edge the pull runs over.
    expect(auxEdgeInk(2, { before: 0, after: 20, onBoundary: [true, false] }, 5, SHEET)).toBeNull();
  });

  it('draws nothing where the pull would turn the crease inside out', () => {
    expect(auxEdgeInk(100, { ...ALONE, onBoundary: [true, true] }, 60, SHEET)).toBeNull();
  });
});

describe('runOver', () => {
  /** An edge of 10 whose crease starts 5 before it and ends 20 past it. */
  const run: CreaseRun = { before: 0.5, after: 2, onBoundary: [true, false] };

  it('sees the same crease from a stretch of the edge', () => {
    // From 2 to 4 along it: 7 behind and 26 ahead, in lengths of 2.
    expect(runOver(run, 0.2, 0.4)).toEqual({
      before: expect.closeTo(3.5, 9),
      after: expect.closeTo(13, 9),
      onBoundary: [true, false],
    });
    expect(runOver(run, 0, 1)).toEqual(run);
  });

  it('reads it backwards when the stretch does', () => {
    expect(runOver(run, 1, 0)).toEqual(reversedRun(run));
    expect(runOver(run, 0.4, 0.2)).toEqual({
      before: expect.closeTo(13, 9),
      after: expect.closeTo(3.5, 9),
      onBoundary: [false, true],
    });
  });

  it('has nothing to say of a stretch of no length', () => {
    expect(runOver(run, 0.3, 0.3)).toEqual(ALONE);
  });
});

describe('creaseRuns', () => {
  /** Edges of a graph from points by vertex and pairs of vertices, all of them creases that erode. */
  const graph = (points: [number, number][], pairs: [number, number][]): RunGraphEdge[] =>
    pairs.map(([u, v]) => ({
      u,
      v,
      from: { x: points[u]![0], y: points[u]![1] },
      to: { x: points[v]![0], y: points[v]![1] },
      joins: true,
    }));

  it('joins the pieces of a straight crease through a crossing, each in its own direction', () => {
    // 0–1–2 along x, crossed at 1 by 3–1–4.
    const edges = graph(
      [
        [0, 0],
        [2, 0],
        [6, 0],
        [2, -1],
        [2, 3],
      ],
      [
        [0, 1],
        [2, 1],
        [3, 1],
        [1, 4],
      ]
    );
    const outline = new Set([0]);
    expect(creaseRuns(edges, (vertex) => outline.has(vertex), 1e-9)).toEqual([
      { before: 0, after: 2, onBoundary: [true, false] },
      { before: 0, after: 0.5, onBoundary: [false, true] },
      { before: 0, after: 3, onBoundary: [false, false] },
      { before: 1 / 3, after: 0, onBoundary: [false, false] },
    ]);
  });

  it('ends a crease where it retreats, and where it turns', () => {
    const points: [number, number][] = [
      [0, 0],
      [2, 0],
      [6, 0],
      [6, 4],
    ];
    const edges = graph(points, [
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
    // An outline runs through vertex 1: a crease on each side of it.
    expect(creaseRuns(edges, (vertex) => vertex === 1, 1e-9)).toEqual([
      { before: 0, after: 0, onBoundary: [false, true] },
      { before: 0, after: 0, onBoundary: [true, false] },
      { before: 0, after: 0, onBoundary: [false, false] },
    ]);
  });

  it('joins a short piece and a long one where only the long one runs straight on', () => {
    // The long one ends 0.005 off the short one's line, which ends a tenth of that off the long one's.
    const points: [number, number][] = [
      [0, 0],
      [1, 0],
      [11, 0.005],
    ];
    const short = { before: 0, after: expect.closeTo(10, 4), onBoundary: [true, false] };
    const long = { before: expect.closeTo(0.1, 4), after: 0, onBoundary: [true, false] };
    const runsOf = (pairs: [number, number][]) =>
      creaseRuns(graph(points, pairs), (vertex) => vertex === 0, 1e-3);
    expect(
      runsOf([
        [0, 1],
        [1, 2],
      ])
    ).toEqual([short, long]);
    expect(
      runsOf([
        [1, 2],
        [0, 1],
      ])
    ).toEqual([long, short]);
  });

  it('has none for an edge that is no crease', () => {
    const [edge] = graph(
      [
        [0, 0],
        [1, 0],
      ],
      [[0, 1]]
    );
    expect(creaseRuns([{ ...edge!, joins: false }], () => false, 1e-9)).toEqual([null]);
    expect(creaseRunEnds([{ ...edge!, joins: false }], () => false, 1e-9)).toEqual([null]);
  });

  it('says where each crease ends, in each piece’s own direction', () => {
    // The crossing above: 0–1–2 along x, its middle piece stored 2 to 1, and
    // 3–1–4 across it.
    const edges = graph(
      [
        [0, 0],
        [2, 0],
        [6, 0],
        [2, -1],
        [2, 3],
      ],
      [
        [0, 1],
        [2, 1],
        [3, 1],
        [1, 4],
      ]
    );
    expect(creaseRunEnds(edges, (vertex) => vertex === 0, 1e-9)).toEqual([
      [0, 2],
      [2, 0],
      [3, 4],
      [3, 4],
    ]);
    // A crease that retreats or turns ends there.
    const bent = graph(
      [
        [0, 0],
        [2, 0],
        [6, 0],
        [6, 4],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
      ]
    );
    expect(creaseRunEnds(bent, (vertex) => vertex === 1, 1e-9)).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
  });
});

/**
 * A strip of three squares, 0–3 along the bottom and 4–7 along the top, its two
 * inner sides facet edges: an aux crease crosses it along the middle, on 8–11,
 * from the left side to the right.
 */
const STRIP = {
  positions: [
    [0, 0, 0],
    [1, 0, 0],
    [2, 0, 0],
    [3, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [2, 1, 0],
    [3, 1, 0],
    [0, 0.5, 0],
    [1, 0.5, 0],
    [2, 0.5, 0],
    [3, 0.5, 0],
  ].flat(),
  topology: {
    edgeIndices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 11],
      [11, 7],
      [7, 6],
      [6, 5],
      [5, 4],
      [4, 8],
      [8, 0], // the paper's edge
      [8, 9],
      [10, 9],
      [10, 11], // the crease, in three pieces
      [1, 9],
      [9, 5],
      [2, 10],
      [10, 6], // facets
    ].flat(),
    edgeAssignments: [
      ...new Array<number>(10).fill(EDGE_CODE.border),
      ...new Array<number>(3).fill(EDGE_CODE.aux),
      ...new Array<number>(4).fill(EDGE_CODE.facet),
    ],
  },
};

describe('meshCreaseRuns', () => {
  it('finds the crease each aux edge of a mesh is a piece of', () => {
    const runs = meshCreaseRuns(STRIP.topology, STRIP.positions, 1e-9)!;
    expect(creaseRunAt(runs, 10)).toEqual({ before: 0, after: 2, onBoundary: [true, true] });
    expect(creaseRunAt(runs, 11)).toEqual({ before: 1, after: 1, onBoundary: [true, true] });
    expect(creaseRunAt(runs, 12)).toEqual({ before: 2, after: 0, onBoundary: [true, true] });
    // No other edge has one.
    for (const edge of [0, 4, 9, 13]) expect(creaseRunAt(runs, edge)).toEqual(ALONE);
  });

  it('has nothing to state for a mesh with no aux edge', () => {
    const edgeAssignments = STRIP.topology.edgeAssignments.map((code) =>
      code === EDGE_CODE.aux ? EDGE_CODE.facet : code
    );
    expect(
      meshCreaseRuns({ ...STRIP.topology, edgeAssignments }, STRIP.positions, 1e-9)
    ).toBeUndefined();
  });
});

describe('meshAuxCreases', () => {
  it('finds each aux edge’s crease and where it ends, from one walk', () => {
    const { runs, ends } = meshAuxCreases(STRIP.topology, STRIP.positions, 1e-9)!;
    expect([...runs]).toEqual([...meshCreaseRuns(STRIP.topology, STRIP.positions, 1e-9)!]);
    // The crease runs 8 to 11; its middle piece is stored 10 to 9.
    expect([...ends.slice(20, 26)]).toEqual([8, 11, 11, 8, 8, 11]);
    // No other edge has one.
    for (const edge of [0, 4, 9, 13])
      expect([...ends.slice(edge * 2, edge * 2 + 2)]).toEqual([-1, -1]);
  });
});

describe('meshFoldRuns', () => {
  /** The strip with its crease a fold: a mountain, a valley, a mountain. */
  const FOLDED = {
    ...STRIP.topology,
    edgeAssignments: STRIP.topology.edgeAssignments.map((code, edge) =>
      code !== EDGE_CODE.aux ? code : edge === 11 ? EDGE_CODE.valley : EDGE_CODE.mountain
    ),
  };

  it('joins the pieces of a straight fold, whichever way each is folded, and never retreats', () => {
    const runs = meshFoldRuns(FOLDED, STRIP.positions, 1e-9)!;
    expect(creaseRunAt(runs, 10)).toEqual({ before: 0, after: 2, onBoundary: [false, false] });
    expect(creaseRunAt(runs, 11)).toEqual({ before: 1, after: 1, onBoundary: [false, false] });
    expect(creaseRunAt(runs, 12)).toEqual({ before: 2, after: 0, onBoundary: [false, false] });
    for (const edge of [0, 4, 9, 13]) expect(creaseRunAt(runs, edge)).toEqual(ALONE);
  });

  it('has nothing to state for a mesh with no fold', () => {
    expect(meshFoldRuns(STRIP.topology, STRIP.positions, 1e-9)).toBeUndefined();
  });
});

describe('edgeCreaseRuns', () => {
  it('is what the topology states of its aux edges', () => {
    const auxRuns = meshCreaseRuns(STRIP.topology, STRIP.positions, 1e-9)!;
    expect([...edgeCreaseRuns({ ...STRIP.topology, auxRuns })]).toEqual([...auxRuns]);
  });

  it('takes each aux edge for a crease of its own where nothing is stated', () => {
    const runs = edgeCreaseRuns(STRIP.topology);
    expect(creaseRunAt(runs, 10)).toEqual({ ...ALONE, onBoundary: [true, false] });
    expect(creaseRunAt(runs, 11)).toEqual(ALONE);
    expect(creaseRunAt(runs, 12)).toEqual({ ...ALONE, onBoundary: [false, true] });
    expect(creaseRunAt(runs, 0)).toEqual(ALONE);
  });

  it('never lets an edge that is no aux crease retreat, whatever is stated', () => {
    const auxRuns = new Float32Array(STRIP.topology.edgeAssignments.length * 3).fill(3);
    const runs = edgeCreaseRuns({ ...STRIP.topology, auxRuns });
    expect(creaseRunAt(runs, 0)).toEqual(ALONE);
    expect(creaseRunAt(runs, 10)).toEqual({ before: 3, after: 3, onBoundary: [true, true] });
  });

  it('gives a fold the fold it is a piece of where that is stated, and never lets it retreat', () => {
    const edgeAssignments = STRIP.topology.edgeAssignments.map((code) =>
      code === EDGE_CODE.aux ? EDGE_CODE.valley : code
    );
    const folded = { ...STRIP.topology, edgeAssignments };
    // Stated none, a fold is one of its own.
    expect(creaseRunAt(edgeCreaseRuns(folded), 11)).toEqual(ALONE);
    const foldRuns = new Float32Array(edgeAssignments.length * 3).fill(3);
    const runs = edgeCreaseRuns({ ...folded, foldRuns });
    expect(creaseRunAt(runs, 11)).toEqual({ before: 3, after: 3, onBoundary: [false, false] });
    // The paper's edge has none, whatever is stated.
    expect(creaseRunAt(runs, 0)).toEqual(ALONE);
  });
});

describe('packCreaseRuns', () => {
  it('packs a run per edge, its flags as the erode bits', () => {
    const run: CreaseRun = { before: 0.5, after: 2, onBoundary: [false, true] };
    const packed = packCreaseRuns([null, run])!;
    expect([...packed]).toEqual([0, 0, 0, 0.5, 2, EDGE_BOUNDARY_B]);
    expect(creaseRunAt(packed, 1)).toEqual(run);
    expect(packCreaseRuns([{ ...run, onBoundary: [true, true] }])![2]).toBe(
      EDGE_BOUNDARY_A | EDGE_BOUNDARY_B
    );
    expect(packCreaseRuns([null, null])).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { normalizePoint, prepareFoldModel } from '@treemaker/origami-simulator';
import type { FoldArtifacts, FoldDocument } from '../engine/types';
import { FOLD_MAGNITUDE_UNITS_PER_DEGREE } from './foldAngle';
import {
  assignmentByKeyOf,
  buildSegmentFold,
  buildSegmentSimulationFold,
  flatPlaneReader,
  pointInSegment,
  resolveCpSegments,
  segmentFoldDocument,
  segmentThumbnailSvg,
  simulationFacesForSegment,
} from './creasePatternSegmentation';

describe('flatPlaneReader', () => {
  const MODEL: number[][] = [
    [0, 0],
    [300, 0],
    [300, 120],
    [40, 200],
  ];

  it('leaves a base fold alone: it is already model space', () => {
    const read = flatPlaneReader({ vertices_coords: MODEL } as unknown as FoldDocument);
    expect(MODEL.map(read)).toEqual([
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 120 },
      { x: 40, y: 200 },
    ]);
  });

  it('undoes the simulator lift, sign and all', () => {
    // The property the whole module rests on, and the one that broke: a
    // simulation fold's vertices must read back as the crease pattern's own
    // coordinates. Run through the real `prepareFoldModel` rather than a
    // hand-lifted fixture, so the two cannot drift apart.
    const prepared = prepareFoldModel({
      vertices_coords: MODEL,
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 2],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'M'],
      faces_vertices: [
        [0, 1, 2],
        [0, 2, 3],
      ],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    const lifted = prepared.fold.vertices_coords as number[][];
    // Lifted really does mean lifted — otherwise the assertion below is vacuous.
    expect(lifted[2]).toEqual(normalizePoint(MODEL[2]!));
    expect(lifted[2]![2]).toBe(-120);

    const read = flatPlaneReader({ vertices_coords: lifted } as unknown as FoldDocument);
    expect(lifted.map(read)).toEqual(MODEL.map(([x, y]) => ({ x, y })));
  });
});

function unitSquare(
  offsetX: number,
  baseVertex: number
): {
  coords: number[][];
  edges: [number, number][];
  face: number[];
} {
  const v = baseVertex;
  return {
    coords: [
      [offsetX, 0],
      [offsetX + 1, 0],
      [offsetX + 1, 1],
      [offsetX, 1],
    ],
    edges: [
      [v, v + 1],
      [v + 1, v + 2],
      [v + 2, v + 3],
      [v + 3, v],
    ],
    face: [v, v + 1, v + 2, v + 3],
  };
}

describe('segmentFoldDocument', () => {
  it('separates two fully disjoint squares', () => {
    const a = unitSquare(0, 0);
    const b = unitSquare(2, 4);
    const fold: FoldDocument = {
      vertices_coords: [...a.coords, ...b.coords],
      edges_vertices: [...a.edges, ...b.edges],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B'],
      faces_vertices: [a.face, b.face],
    };
    const segments = segmentFoldDocument(fold);
    expect(segments).toHaveLength(2);
    expect(segments[0]!.faceIndices).toHaveLength(1);
    // Deterministic reading order: left square (minX 0) is first.
    expect(segments[0]!.bounds.minX).toBe(0);
    expect(segments[1]!.bounds.minX).toBe(2);
  });

  it('separates two squares that share a border edge', () => {
    // Square A: 0,1,2,3. Square B reuses edge 1-2 and adds vertices 4,5.
    const fold: FoldDocument = {
      vertices_coords: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [2, 0],
        [2, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [1, 4],
        [4, 5],
        [5, 2],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B'],
      faces_vertices: [
        [0, 1, 2, 3],
        [1, 4, 5, 2],
      ],
    };
    const segments = segmentFoldDocument(fold);
    expect(segments).toHaveLength(2);
  });

  it('keeps a square split by an interior valley crease as one segment', () => {
    const fold: FoldDocument = {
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
      faces_vertices: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    };
    const segments = segmentFoldDocument(fold);
    expect(segments).toHaveLength(1);
    expect(segments[0]!.faceIndices).toHaveLength(2);
    // Boundary ring excludes the interior crease: the square perimeter.
    expect(pointInSegment(segments[0]!, { x: 0.5, y: 0.5 })).toBe(true);
    expect(pointInSegment(segments[0]!, { x: 5, y: 5 })).toBe(false);
  });

  it('reads the paper plane when the fold lies in X-Z (simulator coords)', () => {
    // Simulator folds use [x, 0, z]: paper in X-Z, Y is the flat normal.
    const fold: FoldDocument = {
      vertices_coords: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
      edges_assignment: ['B', 'B', 'B', 'B'],
      faces_vertices: [[0, 1, 2, 3]],
    };
    const [segment] = segmentFoldDocument(fold);
    // Bounds must be non-degenerate in both display axes (X and Z, not Y).
    expect(segment!.bounds.maxX - segment!.bounds.minX).toBeCloseTo(1);
    expect(segment!.bounds.maxY - segment!.bounds.minY).toBeCloseTo(1);
    expect(segment!.boundary[0]?.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps a border wall when another crease is drawn over it', () => {
    // Authors lay down reference lines and draw the real crease on top, so the
    // same span can carry two assignments. The border must still divide the two
    // squares regardless of which one is stored last.
    const a = unitSquare(0, 0);
    const b = unitSquare(1, 0);
    const fold: FoldDocument = {
      vertices_coords: [...a.coords, ...b.coords],
      edges_vertices: [...a.edges, ...b.edges, a.edges[1]!],
      // The duplicate of the shared wall is stored last, as a valley.
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'V'],
      faces_vertices: [a.face, b.face],
    };
    expect(segmentFoldDocument(fold)).toHaveLength(2);
  });

  it('returns no segments for an empty fold', () => {
    expect(
      segmentFoldDocument({ vertices_coords: [], edges_vertices: [], faces_vertices: [] })
    ).toEqual([]);
  });
});

describe('assignmentByKeyOf', () => {
  it('builds one map per fold, with border over a crease drawn on top of it', () => {
    const square = unitSquare(0, 0);
    const fold: FoldDocument = {
      vertices_coords: square.coords,
      edges_vertices: [...square.edges, square.edges[0]!],
      edges_assignment: ['B', 'B', 'B', 'B', 'V'],
      faces_vertices: [square.face],
    };
    const map = assignmentByKeyOf(fold);
    expect(assignmentByKeyOf(fold)).toBe(map);
    expect(map.get(`${Math.min(...square.edges[0]!)}:${Math.max(...square.edges[0]!)}`)).toBe('B');
    // Another fold — even an identical copy — gets its own.
    expect(assignmentByKeyOf({ ...fold })).not.toBe(map);
  });
});

describe('buildSegmentFold', () => {
  it('re-indexes a segment into a compact, self-contained fold', () => {
    const a = unitSquare(0, 0);
    const b = unitSquare(2, 4);
    const fold: FoldDocument = {
      vertices_coords: [...a.coords, ...b.coords],
      edges_vertices: [...a.edges, ...b.edges],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B'],
      faces_vertices: [a.face, b.face],
    };
    const segments = segmentFoldDocument(fold);
    const sub = buildSegmentFold(fold, segments[1]!); // right square
    expect(sub.vertices_coords).toHaveLength(4);
    expect(sub.edges_vertices).toHaveLength(4);
    expect(sub.faces_vertices).toHaveLength(1);
    expect(sub.faces_vertices[0]).toEqual([0, 1, 2, 3]);
    expect(sub.edges_assignment).toEqual(['B', 'B', 'B', 'B']);
    // Coordinates preserved (right square starts at x=2).
    expect(sub.vertices_coords[0]).toEqual([2, 0]);
    // Whole-sheet derived arrays are dropped so prepareFoldModel rebuilds them.
    expect(sub.faces_edges).toBeUndefined();
    expect(sub.edges_faces).toBeUndefined();
  });

  it('re-indexes edge-aligned extension arrays alongside the edges', () => {
    // The kernel's FOLD export carries per-edge extensions (line colors, custom
    // colors) positionally. Carrying them into a sub-fold unchanged pairs each
    // kept edge with a *different* edge's colour — and on re-import the line
    // colour extension outranks edges_assignment, so the crease types come back
    // scrambled.
    const a = unitSquare(0, 0);
    const b = unitSquare(2, 4);
    const fold: FoldDocument = {
      vertices_coords: [...a.coords, ...b.coords],
      edges_vertices: [...a.edges, ...b.edges],
      edges_assignment: ['M', 'M', 'M', 'M', 'B', 'B', 'B', 'B'],
      faces_vertices: [a.face, b.face],
      // Left square = mountains (1), right square = borders (0).
      'oristudio:edges_line_colors': [1, 1, 1, 1, 0, 0, 0, 0],
      'oriedita:edges_colors': ['', '', '', '', '#ff0000', '#ff0000', '#ff0000', '#ff0000'],
    };
    const segments = segmentFoldDocument(fold);
    const sub = buildSegmentFold(fold, segments[1]!); // right square: edges 4..7

    expect(sub.edges_assignment).toEqual(['B', 'B', 'B', 'B']);
    expect(sub['oristudio:edges_line_colors']).toEqual([0, 0, 0, 0]);
    expect(sub['oriedita:edges_colors']).toEqual(['#ff0000', '#ff0000', '#ff0000', '#ff0000']);
  });
});
describe('cpThumbnailSvg', () => {
  it('draws thumbnails the same way up as the export and the editor', () => {
    // Shares the y-down convention with foldProjector; flipping here left the
    // export dialog's thumbnails upside down next to their own preview.
    const fold: FoldDocument = {
      vertices_coords: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
      edges_assignment: ['B', 'M', 'B', 'B'],
      faces_vertices: [[0, 1, 2, 3]],
    };
    const [segment] = segmentFoldDocument(fold);
    const svg = segmentThumbnailSvg(fold, segment!, { size: 100 });

    // The mountain crease is the y=0..10 edge at x=10; find every drawn y.
    const ys = [...svg.matchAll(/y1="([\d.]+)" x2="[\d.]+" y2="([\d.]+)"/g)].flatMap((m) => [
      Number(m[1]),
      Number(m[2]),
    ]);
    expect(ys.length).toBeGreaterThan(0);

    // Project the corners directly and confirm low fold y ⇒ low SVG y.
    const topEdge = svg.match(/x1="([\d.]+)" y1="([\d.]+)"/);
    expect(topEdge).not.toBeNull();
    expect(Math.min(...ys)).toBeLessThan(Math.max(...ys));
    // The first drawn edge starts at fold (0,0), which must be the topmost point.
    expect(Number(topEdge![2])).toBeCloseTo(Math.min(...ys), 5);
  });

  it('inks a crease folded short of 180° through the encoder it is given, and nothing else', () => {
    // A square split by a 90° valley diagonal and a full mountain one.
    const fold: FoldDocument = {
      vertices_coords: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [5, 5],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 4],
        [4, 2],
        [1, 4],
        [4, 3],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'V', 'V', 'M', 'M'],
      edges_foldAngle: [0, 0, 0, 0, 90, 90, -180, -179.9999999],
      faces_vertices: [
        [0, 1, 4],
        [1, 2, 4],
        [2, 3, 4],
        [3, 0, 4],
      ],
    };
    const [segment] = segmentFoldDocument(fold);
    const strokes = { B: '#111111', M: '#ff0000', V: '#0000ff', F: '#00ffff' };
    const seen: [string, number][] = [];
    const svg = segmentThumbnailSvg(fold, segment!, {
      strokes,
      foldAngleInk: (ink, magnitude) => {
        seen.push([ink, magnitude]);
        return { stroke: '#abcdef', opacity: 0.5 };
      },
    });
    // Only the two 90° valleys, at their own ink and magnitude.
    expect(seen).toEqual([
      ['#0000ff', 90 * FOLD_MAGNITUDE_UNITS_PER_DEGREE],
      ['#0000ff', 90 * FOLD_MAGNITUDE_UNITS_PER_DEGREE],
    ]);
    expect(svg.match(/stroke="#abcdef" stroke-opacity="0.500"/g)).toHaveLength(2);
    expect(svg.match(/stroke="#ff0000"/g)).toHaveLength(2);
    // Without an encoder every crease is drawn at its full colour, as before.
    expect(segmentThumbnailSvg(fold, segment!, { strokes })).not.toContain('stroke-opacity');
  });
});

describe('regions are of the crease pattern, not of the simulation mesh', () => {
  /** Two disjoint unit squares, one per region. */
  function twoSquares(): FoldDocument {
    const a = unitSquare(0, 0);
    const b = unitSquare(2, 4);
    return {
      vertices_coords: [...a.coords, ...b.coords],
      edges_vertices: [...a.edges, ...b.edges],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B'],
      faces_vertices: [a.face, b.face],
    } as unknown as FoldDocument;
  }

  /**
   * The same paper as a mesh: every quad split into two triangles, and one of
   * them dropped the way `prepareFoldModel` drops a degenerate face. That drop
   * is what used to renumber the region list, because segmenting the mesh saw a
   * different partition from segmenting the crease pattern.
   */
  function meshOf(base: FoldDocument): FoldDocument {
    const [a, b] = base.faces_vertices!;
    return {
      ...base,
      // Lifted by the real `normalizePoint`, not a transcription of it: the
      // whole point of this test is that the bridge from a region to the mesh
      // survives that lift, and a fixture spelling it out by hand would keep
      // passing after the lift changed under it.
      vertices_coords: base.vertices_coords!.map((coord) => normalizePoint(coord)),
      faces_vertices: [
        [a![0]!, a![1]!, a![2]!],
        [a![0]!, a![2]!, a![3]!],
        [b![0]!, b![1]!, b![2]!],
      ],
    } as unknown as FoldDocument;
  }

  it('segments the crease pattern, so ids do not depend on the mesh', () => {
    const fold = twoSquares();
    const artifacts = {
      fold,
      simulation_model: { fold: meshOf(fold), crease_params: [] },
    } as unknown as FoldArtifacts;

    const segments = resolveCpSegments(artifacts);
    expect(segments.map((segment) => segment.id)).toEqual([0, 1]);
    // Both regions are still whole squares, not the mesh's three triangles.
    expect(segments[0]!.bounds).toMatchObject({ minX: 0, maxX: 1 });
    expect(segments[1]!.bounds).toMatchObject({ minX: 2, maxX: 3 });
  });

  it('bridges a region to the mesh by geometry, not by shared face index', () => {
    const fold = twoSquares();
    const mesh = meshOf(fold);
    const artifacts = {
      fold,
      simulation_model: { fold: mesh, crease_params: [] },
    } as unknown as FoldArtifacts;
    const [left, right] = resolveCpSegments(artifacts);

    // Region 0 is mesh triangles 0 and 1; region 1 is triangle 2. Sharing
    // indices would have handed region 1 the mesh's *second* face, which is the
    // other half of region 0's square.
    expect(simulationFacesForSegment(mesh, left!)).toEqual([0, 1]);
    expect(simulationFacesForSegment(mesh, right!)).toEqual([2]);

    const rightFold = buildSegmentSimulationFold(artifacts, right!);
    expect(rightFold.faces_vertices).toHaveLength(1);
    for (const coord of rightFold.vertices_coords!) {
      expect(coord[0]).toBeGreaterThanOrEqual(2);
    }
  });

  it('yields no mesh faces when the region describes different paper', () => {
    // The signal the store turns into "unavailable": artifacts in another
    // coordinate space (an importer's unit square against a 400-space document)
    // rather than a silently empty window.
    const fold = twoSquares();
    const mesh = meshOf(fold);
    const elsewhere = resolveCpSegments({
      fold: {
        ...fold,
        vertices_coords: fold.vertices_coords!.map(([x, y]) => [x! + 1000, y]),
      },
    } as unknown as FoldArtifacts)[0]!;
    expect(simulationFacesForSegment(mesh, elsewhere)).toEqual([]);
  });
});

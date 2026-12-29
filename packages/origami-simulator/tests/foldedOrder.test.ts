import { describe, expect, it } from 'vitest';
import {
  coveringTriangles,
  largestTriangles,
  type FoldedOrder,
  type PosedMesh,
} from '../src/foldedOrder.js';

type Point = readonly [x: number, y: number, z: number];

/** Triangles that share no vertex, by their corners. */
const meshOf = (triangles: readonly (readonly Point[])[]): PosedMesh => ({
  positions: triangles.flat(2),
  faceIndices: Array.from({ length: 3 * triangles.length }, (_, corner) => corner),
});

/**
 * A triangle of paper `size` across, at a height, front up: its middle over the origin.
 * Tipped, it is turned about the x axis by so many degrees.
 */
const paper = (y: number, { size = 1, tipped = 0 } = {}): Point[] => {
  const [sin, cos] = [Math.sin((tipped * Math.PI) / 180), Math.cos((tipped * Math.PI) / 180)];
  const corners = [
    [-size, -size],
    [size, -size],
    [0, 2 * size],
  ];
  return corners.map(([x, z]) => [x!, y + z! * sin, z! * cos]);
};
const turnedOver = (corners: readonly Point[]) => [...corners].reverse();

/** Face 0 over face 1 over face 2, the middle one with its back up. */
const ORDER: FoldedOrder = {
  // Two triangles of face 1, and one of no face.
  faces: new Int32Array([0, 1, 1, 2, -1]),
  frontUp: new Uint8Array([1, 0, 1]),
  pairs: new Uint32Array([0, 1, 0, 2, 1, 2]),
  largest: new Uint32Array([0, 1, 3]),
};
/** The finished fold, but for the top two layers, which have slipped through each other. */
const FOLDED = meshOf([
  paper(0.1),
  turnedOver(paper(0.2)),
  turnedOver(paper(0.2, { size: 0.3 })),
  paper(0),
  paper(0.3),
]);
const [FRONT, BACK] = [1, -1];

/** The triangles, each by the side of the paper it shows. */
const showing = (...sides: number[]) =>
  sides.map((winding, source) => ({ source, winding: winding * 40 }));

describe('the triangles a folded order lays over each', () => {
  it('are those of the faces above, seen from above', () => {
    expect(coveringTriangles(ORDER, showing(FRONT, BACK, BACK, FRONT, FRONT), FOLDED)).toEqual([
      [],
      [0],
      [0],
      [0, 1, 2],
      [],
    ]);
  });

  it('are those of the faces below, seen from below', () => {
    expect(coveringTriangles(ORDER, showing(BACK, FRONT, FRONT, BACK, FRONT), FOLDED)).toEqual([
      [1, 2, 3],
      [3],
      [3],
      [],
      [],
    ]);
  });

  it('are none of a face seen from the other side', () => {
    // Face 1 is still on its way over: seen from below where the others are seen from above.
    expect(coveringTriangles(ORDER, showing(FRONT, FRONT, FRONT, FRONT, FRONT), FOLDED)).toEqual([
      [],
      [],
      [],
      [0],
      [],
    ]);
  });

  it('are asked of the triangles that are drawn', () => {
    // One of face 1's two is edge-on and left out, so the ones after it move up.
    const drawn = [
      { source: 0, winding: 40 },
      { source: 2, winding: -40 },
      { source: 3, winding: 40 },
    ];
    expect(coveringTriangles(ORDER, drawn, FOLDED)).toEqual([[], [0], [0, 1]]);
  });

  it('are one list for a face, however many triangles it has', () => {
    const covering = coveringTriangles(ORDER, showing(FRONT, BACK, BACK, FRONT, FRONT), FOLDED);
    expect(covering[1]).toBe(covering[2]);
  });
});

describe('a folded order where the fold is still open', () => {
  const PAIR: FoldedOrder = {
    faces: new Int32Array([0, 1]),
    frontUp: new Uint8Array([1, 1]),
    pairs: new Uint32Array([0, 1]),
    largest: new Uint32Array([0, 1]),
  };
  /** Whether face 0 is drawn over face 1, both seen from above. */
  const overlaid = (upper: Point[], lower: Point[]) =>
    coveringTriangles(PAIR, showing(FRONT, FRONT), meshOf([upper, lower]))[1]!.length > 0;

  it('is kept by layers that lie as it says, however far apart', () => {
    expect(overlaid(paper(0.1), paper(0))).toBe(true);
    expect(overlaid(paper(5), paper(0))).toBe(true);
  });

  it('is kept by layers that have slipped a little way through each other', () => {
    expect(overlaid(paper(0), paper(0.1))).toBe(true);
    expect(overlaid(paper(0, { tipped: 20 }), paper(0, { tipped: -20 }))).toBe(true);
  });

  it('is not yet that of a layer well behind the one it will cover', () => {
    expect(overlaid(paper(0), paper(2))).toBe(false);
    // As far, for their size.
    expect(overlaid(paper(0, { size: 0.05 }), paper(0.1, { size: 0.05 }))).toBe(false);
  });

  it('goes by the larger of two layers', () => {
    expect(overlaid(paper(0, { size: 0.05 }), paper(0.1))).toBe(true);
    expect(overlaid(paper(0), paper(0.1, { size: 0.05 }))).toBe(true);
    // Which way is down is mostly the larger one's to say too, however the other is tipped.
    expect(overlaid(paper(0, { size: 0.3, tipped: 70 }), paper(0.8))).toBe(false);
    expect(overlaid(paper(0), paper(0.8, { size: 0.3, tipped: 70 }))).toBe(false);
  });

  it('allows layers less the more they still stand open to each other', () => {
    expect(overlaid(paper(0), paper(0.3))).toBe(true);
    expect(overlaid(paper(0, { tipped: 80 }), paper(0.3, { tipped: -80 }))).toBe(false);
    expect(overlaid(paper(0, { tipped: 80 }), paper(-0.3, { tipped: -80 }))).toBe(true);
  });
});

describe('the triangles that stand for the faces of a fold', () => {
  it('are the largest of each', () => {
    const sheet = meshOf([
      paper(0, { size: 0.4 }),
      paper(0, { size: 0.2 }),
      paper(0, { size: 0.3 }),
      paper(0, { size: 0.9 }),
    ]);
    expect([...largestTriangles(new Int32Array([1, 0, 0, -1]), 2, sheet)]).toEqual([2, 0]);
  });
});

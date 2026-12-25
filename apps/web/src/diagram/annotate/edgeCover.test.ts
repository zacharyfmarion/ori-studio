import { describe, expect, it } from 'vitest';
import type { PicturePoint } from './annotationModel';
import { under } from './behindFlaps';
import { facesWithin, paperAlong, slantOfCut, type FoldLine } from './edgeCover';
import { isConvexRing } from './faceOverlap';
import { sidesOf } from './markDepth';
import { pictureCover } from './pictureFlaps';

type Ring = readonly PicturePoint[];

const EVERYTHING: Ring = [
  [-5, -5],
  [5, -5],
  [5, 5],
  [-5, 5],
];
/** Half the pen the edges are drawn in. */
const EDGE = 0.01;

const covers = (rings: readonly Ring[], at: PicturePoint) =>
  rings.some((ring) => under(pictureCover(ring, 0), at));
const faces = (...rings: Ring[]) => rings.map((ring) => pictureCover(ring, 0));

describe('the faces over a mark', () => {
  const SQUARE: Ring = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];

  it('reach the outside of the line their edge is drawn in, whichever way round they go', () => {
    for (const ring of [SQUARE, [...SQUARE].reverse()]) {
      const [face, ...more] = facesWithin(faces(ring), EVERYTHING, EDGE);
      expect(more).toEqual([]);
      const xs = face!.map(([x]) => x);
      expect(Math.min(...xs)).toBeCloseTo(-EDGE, 9);
      expect(Math.max(...xs)).toBeCloseTo(1 + EDGE, 9);
      expect(covers([face!], [-0.9 * EDGE, -0.9 * EDGE])).toBe(true);
      expect(covers([face!], [-1.1 * EDGE, 0.5])).toBe(false);
    }
  });

  it('have a sharp corner cut across, as its line is drawn', () => {
    const sharp: Ring = [
      [0, 0],
      [1, 0.02],
      [1, -0.02],
    ];
    const [face] = facesWithin(faces(sharp), EVERYTHING, EDGE);
    const out = Math.min(...face!.map(([x]) => x));
    expect(out).toBeLessThan(0);
    expect(out).toBeGreaterThan(-4 * EDGE);
  });

  it('are only those on the paper that is reached, and as much of them', () => {
    const reached: Ring = [
      [0.4, 0.4],
      [0.6, 0.4],
      [0.6, 0.6],
      [0.4, 0.6],
    ];
    const away = SQUARE.map(([x, y]): PicturePoint => [x + 2, y]);
    const [face, ...more] = facesWithin(faces(SQUARE, away), reached, EDGE);
    expect(more).toEqual([]);
    expect(covers([face!], [0.5, 0.5])).toBe(true);
    expect(covers([face!], [0.7, 0.5])).toBe(false);
  });

  it('are in convex parts, that make up a hollow one and one that crosses itself', () => {
    const hollow: Ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0.5, 0.2],
      [0, 1],
    ];
    // Two triangles, point to point in the middle.
    const crossed: Ring = [
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ];
    for (const [ring, inside, outside] of [
      [hollow, [0.1, 0.5], [0.5, 0.5]],
      [hollow, [0.9, 0.5], [0.5, 0.9]],
      [crossed, [0.1, 0.5], [0.5, 0.1]],
      [crossed, [0.9, 0.5], [0.5, 0.9]],
    ] as [Ring, PicturePoint, PicturePoint][]) {
      const parts = facesWithin(faces(ring), EVERYTHING, EDGE);
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.every(isConvexRing)).toBe(true);
      expect(covers(parts, inside)).toBe(true);
      expect(covers(parts, outside)).toBe(false);
    }
  });
});

describe('the paper along a mark', () => {
  const WIDE = 0.1;
  const LINE = sidesOf([
    [0, 0],
    [1, 0],
  ]);
  const along = (cut?: { at: number; fold: FoldLine | null }, sides = LINE) =>
    paperAlong(sides, WIDE, { ...(cut ? { cut } : {}), edge: EDGE });

  it('is as wide as is asked to either side, and past the mark’s own ends', () => {
    const paper = along()([0, 1]);
    for (const at of [
      [0.5, 0.09],
      [0.5, -0.09],
      [-0.09, 0],
      [1.09, 0],
    ] as PicturePoint[])
      expect(covers(paper, at)).toBe(true);
    for (const at of [
      [0.5, 0.11],
      [-0.11, 0],
      [1.11, 0],
    ] as PicturePoint[])
      expect(covers(paper, at)).toBe(false);
  });

  it('ends square across where a mark goes under with no fold line there', () => {
    const paper = along({ at: 0.4, fold: null })([0.4, 1]);
    for (const y of [-0.09, 0, 0.09]) {
      expect(covers(paper, [0.41, y])).toBe(true);
      expect(covers(paper, [0.39, y])).toBe(false);
    }
  });

  it('ends along the fold line a mark goes under at, as far as the outside of that', () => {
    // Up through 0.4, half its own pen twice an edge's: what the faces get round them makes up the rest.
    const fold: FoldLine = [[0.3, -0.1], [0.5, 0.1], 3 * EDGE];
    const past = 2 * EDGE * Math.SQRT2;
    for (const [run, way] of [
      [[0.4, 1], 1],
      [[0, 0.4], -1],
    ] as [readonly [number, number], 1 | -1][]) {
      const paper = along({ at: 0.4, fold })(run);
      for (const y of [-0.09, 0, 0.09]) {
        expect(covers(paper, [0.4 + y - way * (past - 0.002), y])).toBe(true);
        expect(covers(paper, [0.4 + y - way * (past + 0.002), y])).toBe(false);
      }
    }
  });

  it('ends square across at a fold line that runs almost along the mark', () => {
    const fold: FoldLine = [
      [0, -0.04],
      [0.8, 0.04],
    ];
    const paper = along({ at: 0.4, fold })([0.4, 1]);
    expect(covers(paper, [0.41, 0.09])).toBe(true);
    expect(covers(paper, [0.41, -0.09])).toBe(true);
    expect(covers(paper, [0.39, 0])).toBe(false);
  });

  it('goes on under a mark that bends back over the fold line further along', () => {
    const back = sidesOf([
      [0, 0],
      [1, 0],
      [1, 0.5],
      [0, 0.5],
    ]);
    const fold: FoldLine = [
      [0.4, -1],
      [0.4, 1],
    ];
    const paper = along({ at: 0.4, fold }, back)([0.4, 2.5]);
    expect(covers(paper, [0.3, 0])).toBe(false);
    expect(covers(paper, [0.2, 0.5])).toBe(true);
  });
});

describe('how far along a mark the cut across it at a fold line runs', () => {
  /** Square across a mark that runs left to right. */
  const ACROSS: PicturePoint = [0, 1];
  const leaning = (degrees: number): FoldLine => {
    const angle = (degrees * Math.PI) / 180;
    return [
      [0, 0],
      [2 * Math.sin(angle), 2 * Math.cos(angle)],
    ];
  };

  it('is as far as that leans, to either side', () => {
    expect(slantOfCut(leaning(0), ACROSS)).toBeCloseTo(0, 9);
    for (const lean of [45, -45, 135]) expect(slantOfCut(leaning(lean), ACROSS)).toBeCloseTo(1, 9);
    expect(slantOfCut(leaning(59), ACROSS)).toBeCloseTo(Math.tan((59 * Math.PI) / 180), 9);
  });

  it('is no way where a mark is cut square across: at no fold line, or one almost along it', () => {
    expect(slantOfCut(null, ACROSS)).toBe(0);
    expect(slantOfCut(leaning(61), ACROSS)).toBe(0);
  });
});

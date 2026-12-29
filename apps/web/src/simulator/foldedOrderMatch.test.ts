import { describe, expect, it } from 'vitest';
import { OrigamiModel, prepareFoldModel, type FoldDocument } from '@treemaker/origami-simulator';
import { foldedOrderOf, type SheetFoldedOrder } from './foldedOrderMatch';

const [WIDTH, HEIGHT] = [300, 200];

/**
 * A crease pattern, y down, of four faces of different shapes round a point off the
 * paper's middle both ways, so a sheet read mirrored, turned or with its axes swapped
 * puts triangles on the wrong faces.
 */
const SHEET: FoldDocument = {
  vertices_coords: [
    [0, 0],
    [120, 0],
    [WIDTH, 0],
    [WIDTH, 80],
    [WIDTH, HEIGHT],
    [180, HEIGHT],
    [0, HEIGHT],
    [0, 50],
    [110, 125],
  ],
  edges_vertices: [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 0],
    [1, 8],
    [3, 8],
    [5, 8],
    [7, 8],
  ],
  edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'M', 'V', 'M', 'M'],
  faces_vertices: [
    [0, 1, 8, 7],
    [1, 2, 3, 8],
    [3, 4, 5, 8],
    [5, 6, 7, 8],
  ],
} as FoldDocument;

/** The sheet as the solver holds it, and the face of the pattern each triangle is cut from. */
function solverSheet(fold: FoldDocument = SHEET) {
  const { originalPositions, prepared } = new OrigamiModel(
    prepareFoldModel(fold, { triangulate: true })
  );
  const cutFrom: number[] = [];
  for (let first = 0; first < prepared.indices.length; first += 3) {
    const corners = prepared.indices.subarray(first, first + 3);
    cutFrom.push(
      SHEET.faces_vertices.findIndex((face) => corners.every((corner) => face.includes(corner)))
    );
  }
  return { flat: originalPositions, triangles: prepared.indices, cutFrom };
}

/** The pattern's face that the fold's face `index` is: the two number them apart. */
const NAMED = [2, 0, 3, 1];

/** The pattern's faces as a fold that stacks them has them. */
function foldedOrder(change: Partial<SheetFoldedOrder> = {}): SheetFoldedOrder {
  return {
    faces: NAMED.map((face) => ({
      ring: SHEET.faces_vertices[face]!.map((vertex) => {
        const [x, y] = SHEET.vertices_coords[vertex] as [number, number];
        return [x - WIDTH / 2, y - HEIGHT / 2] as const;
      }),
      frontUp: face % 2 === 0,
    })),
    width: WIDTH,
    height: HEIGHT,
    pairs: Uint32Array.of(1, 0, 3, 2),
    ...change,
  };
}

/** The pattern's face each triangle was matched to, or -1. */
function patternFaces(faces: Int32Array): number[] {
  return Array.from(faces, (face) => (face < 0 ? -1 : NAMED[face]!));
}

describe('foldedOrderOf', () => {
  it('gives every triangle the face it was cut from, and keeps what the fold says of the faces', () => {
    const { cutFrom, ...sheet } = solverSheet();
    expect(new Set(cutFrom)).toEqual(new Set([0, 1, 2, 3]));

    const { faces, frontUp, pairs } = foldedOrderOf(foldedOrder(), sheet);
    expect(patternFaces(faces)).toEqual(cutFrom);
    expect([...frontUp]).toEqual([1, 1, 0, 0]);
    expect([...pairs]).toEqual([1, 0, 3, 2]);
  });

  it('has every face lie as the largest triangle cut from it does', () => {
    const { cutFrom, ...sheet } = solverSheet();
    const area = (triangle: number) => {
      const [a, b, c] = [0, 1, 2].map((corner) => sheet.triangles[triangle * 3 + corner]! * 3);
      const [ux, uz] = [sheet.flat[b] - sheet.flat[a], sheet.flat[b + 2] - sheet.flat[a + 2]];
      const [vx, vz] = [sheet.flat[c] - sheet.flat[a], sheet.flat[c + 2] - sheet.flat[a + 2]];
      return Math.abs(ux * vz - uz * vx);
    };
    const { largest } = foldedOrderOf(foldedOrder(), sheet);
    expect([...largest]).toEqual(
      NAMED.map((face) => {
        const pieces = [...cutFrom.keys()].filter((triangle) => cutFrom[triangle] === face);
        expect(pieces.length).toBeGreaterThan(1);
        return pieces.sort((a, b) => area(b) - area(a))[0];
      })
    );
  });

  it('matches a sheet wherever and at whatever size the solver holds it', () => {
    const { cutFrom, flat, triangles } = solverSheet();
    const moved = flat.map((value, i) => value * 7 + [40, 3, -25][i % 3]!);
    expect(patternFaces(foldedOrderOf(foldedOrder(), { flat: moved, triangles }).faces)).toEqual(
      cutFrom
    );
  });

  it('measures the paper by its triangles, not by a line that reaches past it', () => {
    const { cutFrom, ...sheet } = solverSheet({
      ...SHEET,
      vertices_coords: [...SHEET.vertices_coords, [-90, 60], [150, 260]],
      edges_vertices: [...SHEET.edges_vertices, [9, 10]],
      edges_assignment: [...(SHEET.edges_assignment ?? []), 'F'],
    });
    expect(patternFaces(foldedOrderOf(foldedOrder(), sheet).faces)).toEqual(cutFrom);
  });

  it('leaves a triangle that lies on none of the faces without one', () => {
    const { cutFrom, ...sheet } = solverSheet();
    const { faces: known } = foldedOrder();
    const faces = known.map((face, index) => (NAMED[index] === 3 ? { ...face, ring: [] } : face));
    expect(patternFaces(foldedOrderOf(foldedOrder({ faces }), sheet).faces)).toEqual(
      cutFrom.map((face) => (face === 3 ? -1 : face))
    );
  });

  it('matches nothing on a paper of other proportions', () => {
    const { cutFrom, ...sheet } = solverSheet();
    const taller = foldedOrderOf(foldedOrder({ height: HEIGHT * 1.1 }), sheet);
    expect([...taller.faces]).toEqual(cutFrom.map(() => -1));
    // The same sheet either way up is two papers, too.
    const turned = foldedOrderOf(foldedOrder({ width: HEIGHT, height: WIDTH }), sheet);
    expect([...turned.faces]).toEqual(cutFrom.map(() => -1));
  });
});

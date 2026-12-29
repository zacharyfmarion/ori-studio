import { describe, expect, it } from 'vitest';
import type { FoldedOrder } from '../src/foldedOrder.js';
import { orderedMesh, type FaceSide, type Run } from '../src/orderedMesh.js';
import { coveringTexels, overTexels, triangleTexels } from '../src/webgl/paperTable.js';

// A strip of four squares folded to and fro, square k between the corners k and k + 1 along
// its bottom and k + 5 and k + 6 along its top.
const STRIP = Uint32Array.from([0, 1, 2, 3].flatMap((k) => [k, k + 1, k + 6, k, k + 6, k + 5]));

/** Square 0 over 1 over 2. The fold stacks square 3 with nothing, and half of it is no face. */
const ORDER: FoldedOrder = {
  faces: Int32Array.from([0, 0, 1, 1, 2, 2, 3, -1]),
  frontUp: Uint8Array.from([1, 0, 1, 0]),
  pairs: Uint32Array.from([0, 1, 0, 2, 1, 2]),
  largest: Uint32Array.from([0, 3, 4, 6]),
};
const TRIANGLES = STRIP.length / 3;
const mesh = orderedMesh(TRIANGLES, ORDER);

/** 1 where three nodes turn counterclockwise to an eye above the finished fold, -1 where clockwise. */
function turns(nodes: readonly number[]): number {
  const [a, b, c] = nodes.map((node) => ({ x: (node % 5) % 2, y: Math.floor(node / 5) }));
  return Math.sign((b!.x - a!.x) * (c!.y - a!.y) - (b!.y - a!.y) * (c!.x - a!.x));
}

/** The triangles in a stretch of the list, each by its nodes. */
const listed = ({ start, count }: Run) =>
  Array.from({ length: count / 3 }, (_, i) =>
    [...mesh.corners.subarray(start + 3 * i, start + 3 * i + 3)].map((corner) => STRIP[corner]!)
  );
const square = (k: number) =>
  [0, 1].map((half) => [...STRIP.subarray(6 * k + 3 * half, 6 * k + 3 * half + 3)]);
/** Triangles whichever node comes first and way they turn, in one order for comparing. */
const named = (list: number[][]) =>
  list.map((nodes) => [...nodes].sort((l, r) => l - r).join('-')).sort();
/** Square k as an eye sees it from one side of the finished fold. */
const seen = (k: number, from: FaceSide['from']): FaceSide =>
  mesh.sides.find((side) => side.face === k && side.from === from)!;

describe('a mesh listed by the faces of its finished fold', () => {
  it('has the paper of every triangle once, wound as the mesh has it', () => {
    const paper = mesh.sides
      .filter(({ from }) => from !== -1)
      .flatMap((side) => listed(side.paper));
    expect(paper.map(String).sort()).toEqual([0, 1, 2, 3].flatMap(square).map(String).sort());
  });

  it.each<[k: number, from: 1 | -1, over: number[]]>([
    [0, 1, []],
    [1, 1, [0]],
    [2, 1, [0, 1]],
    [0, -1, [1, 2]],
    [1, -1, [2]],
    [2, -1, []],
  ])('has over square %i, seen from %i, squares %j', (k, from, over) => {
    const side = seen(k, from);
    const covering = listed(side.over);
    expect(named(covering)).toEqual(named(over.flatMap(square)));
    expect(covering.filter((triangle) => turns(triangle) !== 1)).toEqual([]);
    // Its front is what an eye there sees where that eye sees it turn counterclockwise.
    expect(side.front).toBe(turns(square(k)[0]!) === from);
    expect(listed(side.paper)).toEqual(square(k));
  });

  it('has the sides with nothing over them first', () => {
    const covered = mesh.sides.map(({ over }) => over.count > 0);
    expect(covered).toEqual([false, false, false, true, true, true, true]);
  });

  it('has the paper that lies on nothing as one side, drawn from both at once', () => {
    const both = mesh.sides.filter(({ from }) => from === 0);
    expect(both).toHaveLength(1);
    expect(both[0]).toMatchObject({ face: -1, front: null, over: { count: 0 } });
    expect(listed(both[0]!.paper)).toEqual(square(3));
  });

  it('has a ring where three faces are each over the next, and none in a plain stack', () => {
    const ring = Uint32Array.from([0, 1, 1, 2, 2, 0]);
    expect(orderedMesh(TRIANGLES, { ...ORDER, pairs: ring }).ring).toBe(true);
    expect(mesh.ring).toBe(false);
  });
});

// What the shader reads of it, a texel's four numbers at a time.
describe('a mesh and its finished fold as textures', () => {
  it('has the nodes of each triangle, and its face with the way that looks', () => {
    const { data, dim } = triangleTexels(STRIP, ORDER);
    expect(data).toHaveLength(dim * dim * 4);
    const triangle = (at: number) => [...data.subarray(4 * at, 4 * at + 4)];
    // Faces count from 1, less than 0 where the front looks down.
    const faces = [1, 1, -2, -2, 3, 3, -4, 0];
    faces.forEach((face, at) => {
      expect(triangle(at)).toEqual([...STRIP.subarray(3 * at, 3 * at + 3), face]);
    });
    // And after them the largest of each face, the same way.
    [0, 3, 4, 6].forEach((at, face) => {
      expect(triangle(TRIANGLES + face)).toEqual(triangle(at));
    });
  });

  it('has no face for a mesh that follows no fold', () => {
    const { data } = triangleTexels(STRIP, null);
    for (let at = 0; at < TRIANGLES; at += 1) expect(data[4 * at + 3]).toBe(0);
  });

  it('has a bit for each face that lies over another', () => {
    const { data, dim } = overTexels(ORDER);
    expect(data).toHaveLength(dim * dim * 4);
    const pairs = [0, 1, 2, 3].flatMap((upper) =>
      [0, 1, 2, 3]
        .filter((lower) => {
          const bit = 4 * upper + lower;
          return (data[bit >> 3]! >> (bit & 7)) & 1;
        })
        .map((lower) => [upper, lower])
    );
    expect(pairs.flat()).toEqual([...ORDER.pairs]);
  });

  it.each([
    ['above', 1, [[], [0, 1], [0, 1, 2, 3], []]],
    ['below', -1, [[2, 3, 4, 5], [4, 5], [], []]],
  ])('has the triangles over each face seen from %s, counted from 1', (_from, from, over) => {
    const { data, dim } = coveringTexels(mesh, ORDER.frontUp.length);
    expect(data).toHaveLength(dim * dim * 4);
    over.forEach((triangles, face) => {
      const run = 4 * face + (from > 0 ? 0 : 2);
      const covering = [...data.subarray(data[run]!, data[run + 1]!)];
      expect(covering.sort()).toEqual(triangles.map((triangle) => triangle + 1));
    });
  });
});

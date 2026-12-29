// A mesh listed by the faces of its finished flat fold, for a renderer that paints it in
// that order (`webgl/orderedDraw.ts`): each face's triangles in one run, and the
// triangles that cover it in another.

import type { FoldedOrder } from './foldedOrder.js';

/** A stretch of {@link OrderedMesh.corners}. */
export interface Run {
  start: number;
  count: number;
}

const NONE: Run = { start: 0, count: 0 };

/** A face of the finished fold, as the eye sees it from one side. */
export interface FaceSide {
  /** Which face, or -1 for the paper that has nothing over or under it. */
  face: number;
  /** 1 for the side that looks up in the finished fold, -1 for the other, 0 for both at once. */
  from: -1 | 0 | 1;
  /** Whether that side is the front of the paper; null for both at once. */
  front: boolean | null;
  /** The face's own triangles, wound as the mesh has them. */
  paper: Run;
  /**
   * The triangles that cover it from there, wound to be counterclockwise to an eye that
   * sees the side they look up with.
   */
  over: Run;
}

export interface OrderedMesh {
  /**
   * Corners of the mesh, three to a triangle: where each is in its `faceIndices`, so that
   * a drawing can go by its node or by its triangle.
   */
  corners: Uint32Array;
  /** Those with nothing over them first. */
  sides: FaceSide[];
  /** Whether some faces cover each other in a ring, which leaves none of them on top. */
  ring: boolean;
}

/** List a mesh by the faces of its finished fold. Paper with nothing over or under it is one face. */
export function orderedMesh(triangles: number, order: FoldedOrder): OrderedMesh {
  const rest = order.frontUp.length;
  const above: number[][] = Array.from({ length: rest + 1 }, () => []);
  const below: number[][] = Array.from({ length: rest + 1 }, () => []);
  for (let i = 0; i + 1 < order.pairs.length; i += 2) {
    const [upper, lower] = [order.pairs[i]!, order.pairs[i + 1]!];
    above[lower]!.push(upper);
    below[upper]!.push(lower);
  }
  const members: number[][] = Array.from({ length: rest + 1 }, () => []);
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const face = order.faces[triangle] ?? -1;
    const stacked = face >= 0 && above[face]!.length + below[face]!.length > 0;
    members[stacked ? face : rest]!.push(triangle);
  }

  const corners: number[] = [];
  const list = (faces: readonly number[], wound: (face: number) => boolean): Run => {
    const start = corners.length;
    for (const face of faces) {
      for (const triangle of members[face]!) {
        const first = triangle * 3;
        corners.push(first, ...(wound(face) ? [first + 1, first + 2] : [first + 2, first + 1]));
      }
    }
    return { start, count: corners.length - start };
  };
  const sides: FaceSide[] = [];
  members.forEach((own, face) => {
    if (own.length === 0) return;
    const paper = list([face], () => true);
    if (face === rest) {
      sides.push({ face: -1, from: 0, front: null, paper, over: NONE });
      return;
    }
    const front = order.frontUp[face] === 1;
    const covering = (faces: readonly number[]) => list(faces, (f) => order.frontUp[f] === 1);
    sides.push({ face, from: 1, front, paper, over: covering(above[face]!) });
    sides.push({ face, from: -1, front: !front, paper, over: covering(below[face]!) });
  });
  // Alike ones together, so that a frame changes little from one to the next.
  const kind = ({ from, front, over }: FaceSide) =>
    (over.count > 0 ? 4 : 0) + (from > 0 ? 0 : 2) + (front ? 0 : 1);
  sides.sort((l, r) => kind(l) - kind(r));
  return { corners: Uint32Array.from(corners), sides, ring: hasRing(below) };
}

/** Whether following the lists from some face leads back to it. */
export function hasRing(next: ReadonlyArray<readonly number[]>): boolean {
  // Take away faces nothing leads to until none are left, or only rings and what they lead to.
  const leading = new Int32Array(next.length);
  for (const list of next) for (const face of list) leading[face]! += 1;
  const free = [...leading.keys()].filter((face) => leading[face] === 0);
  for (const face of free) {
    for (const under of next[face]!) if ((leading[under]! -= 1) === 0) free.push(under);
  }
  return free.length < next.length;
}

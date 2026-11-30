import { expect, it } from 'vitest';
import {
  spatialVisibility,
  type Point3,
  type SpatialPlane,
} from '@oristudio/layer-spread';
import { spatialDrawWork } from './folded3dMaterial';

/** The draw budget's sums as `prepareSpatialMaterial` once wrote them: every
 * face's list, one blocker at a time. */
function perFace(
  above: readonly (readonly number[])[],
  triangleFaces: readonly number[]
) {
  const counts = above.map(() => 0);
  triangleFaces.forEach((f) => counts[f]++);
  let relations = 0,
    draws = 0;
  above.forEach((blockers, f) =>
    blockers.forEach((b) => {
      draws += counts[f]! + counts[b]!;
      relations++;
    })
  );
  return { relations, draws };
}

function generator(seed: number) {
  let s = seed >>> 0 || 1;
  return (n: number) => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s % n;
  };
}

const emptyPlane = (normal: Point3): SpatialPlane => ({
  normal,
  origin: [0, 0, 0],
  faces: [],
  groups: [],
  orders: [],
  witnesses: [],
});

it('counts each shared list once, times its faces: the sums over every face', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const next = generator(seed);
    const faceCount = 1 + next(60);
    // Labels repeat across planes: each plane's faces of one label are one
    // display layer there, with a list of their own.
    const planes = [emptyPlane([0, 0, 1]), emptyPlane([1, 0, 0])];
    for (let f = 0; f < faceCount; f++) {
      const p = planes[next(2)]!;
      p.faces.push(f);
      p.groups.push(next(5));
    }
    for (const p of planes)
      for (let k = next(3 * p.faces.length + 1); k > 0; k--)
        p.orders.push([
          p.faces[next(p.faces.length)]!,
          p.faces[next(p.faces.length)]!,
        ]);
    const triangleFaces = Array.from({ length: faceCount }, (_, f) =>
      Array<number>(1 + next(4)).fill(f)
    ).flat();
    for (const eye of [
      [3, -1, 8],
      [-7, 2, -5],
    ] as Point3[]) {
      const { above } = spatialVisibility(
        faceCount,
        planes.filter((p) => p.faces.length),
        eye
      );
      expect(spatialDrawWork(above, triangleFaces), `seed ${seed}`).toEqual(
        perFace(above, triangleFaces)
      );
    }
  }
});

it('counts the lists the faces hold, not the labels of their layers', () => {
  // Label 5 is two display layers, one in each plane, with different lists.
  const planes: SpatialPlane[] = [
    { ...emptyPlane([0, 0, 1]), faces: [0, 1, 2], groups: [5, 5, 6] },
    { ...emptyPlane([1, 0, 0]), faces: [3, 4, 5], groups: [5, 6, 6] },
  ];
  planes[0]!.orders.push([0, 2]);
  planes[1]!.orders.push([3, 4]);
  const triangleFaces = [0, 1, 2, 3, 3, 4, 5, 5, 5];
  const { above } = spatialVisibility(6, planes, [1, 1, 1]);
  expect(above).toEqual([[2], [2], [], [4, 5], [], []]);
  expect(spatialDrawWork(above, triangleFaces)).toEqual({
    relations: 4,
    draws: 2 + 2 + (2 + 1) + (2 + 3),
  });
  // Equal lists held apart, and one list held by faces of different layers.
  const shared = [3];
  const handBuilt = [shared, [3], shared, [], shared, [0, 3]];
  expect(spatialDrawWork(handBuilt, triangleFaces)).toEqual(
    perFace(handBuilt, triangleFaces)
  );
});

it('counts a precreased stack of 1.8 million face pairs as face by face', () => {
  // Eight layers of 512 one-triangle faces, each above the one before.
  const p = emptyPlane([0, 0, 1]);
  for (let f = 0; f < 4096; f++) {
    p.faces.push(f);
    p.groups.push(Math.floor(f / 512));
  }
  for (let l = 1; l < 8; l++) p.orders.push([(l - 1) * 512, l * 512]);
  const { above } = spatialVisibility(4096, [p], [0, 0, 10]);
  const triangleFaces = p.faces;
  const work = spatialDrawWork(above, triangleFaces);
  expect(work).toEqual({ relations: 7 * 512 * 512, draws: 2 * 7 * 512 * 512 });
  expect(work).toEqual(perFace(above, triangleFaces));
});

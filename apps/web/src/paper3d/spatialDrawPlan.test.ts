import { expect, it } from 'vitest';
import {
  spatialPlaneSide,
  spatialVisibility,
  type Point3,
  type SpatialPlane,
} from '@oristudio/layer-spread';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import type { SpatialMeshOrder } from './folded3dMaterial';

const plane = (faces: number[], orders: [number, number][]): SpatialPlane => ({
  faces,
  groups: faces,
  orders,
  normal: [0, 0, 1],
  origin: [0, 0, 0],
  witnesses: [],
});
const order = (planes: SpatialPlane[]): SpatialMeshOrder => ({
  planes,
  ranges: Array.from(
    { length: planes.reduce((n, p) => n + p.faces.length, 0) },
    (_, f) => ({
      faceIndexStart: f * 3,
      faceIndexCount: 3,
      edgeStart: 0,
      edgeCount: 0,
    })
  ),
  triangleFaces: [],
  edgeFaces: [],
});

it('matches CPU direct blockers on either side of independently oriented planes', () => {
  const model = order([
    {
      ...plane(
        [0, 1, 2, 3],
        [
          [0, 2],
          [2, 3],
        ]
      ),
      groups: [0, 0, 2, 3],
    },
    {
      ...plane(
        [4, 5, 6],
        [
          [4, 5],
          [5, 6],
          [6, 4],
        ]
      ),
      normal: [1, 0, 0],
      origin: [3, 0, 0],
    },
  ]);
  const plan = prepareSpatialDrawPlan(model);
  for (const eye of [
    [5, 2, 3],
    [-5, 3, -2],
    [5, 0, -2],
    [-1, 0, 3],
    [3, 0, 0],
  ] as Point3[]) {
    const expected = spatialVisibility(model.ranges.length, model.planes, eye);
    const actual = Array.from(
      { length: model.ranges.length },
      () => [] as readonly number[]
    );
    for (const p of plan) {
      const groups = p[spatialPlaneSide(p.plane, eye)];
      expect(groups.flatMap((g) => g.faces)).toEqual(p.plane.faces);
      for (const group of groups)
        for (const f of group.faces) actual[f] = group.blockers;
    }
    expect(actual).toEqual(expected.above);
  }
  expect(plan.map((p) => p.cyclic)).toEqual([false, true]);
  // No transitive 0 -> 3 relation through the possibly absent face 2.
  expect(plan[0]!.front.find((g) => g.faces.includes(0))!.blockers).toEqual([
    2,
  ]);
});

it('draws a plane’s faces in its own order of them, not by number', () => {
  for (const orders of [[], [[1, 3]]] as [number, number][][]) {
    const plan = prepareSpatialDrawPlan(order([plane([3, 1, 2, 0], orders)]));
    for (const side of ['front', 'back'] as const)
      expect(plan[0]![side].flatMap((g) => g.faces)).toEqual([3, 1, 2, 0]);
  }
});

it('shares masks for consecutive identical rows, keeping one-face layers in face order', () => {
  const model = order([
    plane(
      [0, 1, 2, 3, 4],
      [
        [0, 4],
        [1, 4],
        [3, 4],
      ]
    ),
  ]);
  const plan = prepareSpatialDrawPlan(model)[0]!;
  expect(plan.front).toMatchObject([
    { faces: [0, 1], blockers: [4] },
    { faces: [2], blockers: [] },
    { faces: [3], blockers: [4] },
    { faces: [4], blockers: [] },
  ]);
  expect(plan.back).toMatchObject([
    { faces: [0, 1, 2, 3], blockers: [] },
    { faces: [4], blockers: [0, 1, 3] },
  ]);
});

it('combines only contiguous mask ranges, leaving unrelated triangles out', () => {
  const model = order([
    plane(
      [0, 1, 2, 3, 4, 5],
      [
        [0, 1],
        [0, 2],
        [0, 4],
        [0, 5],
      ]
    ),
  ]);
  const plan = prepareSpatialDrawPlan(model)[0]!;
  expect(plan.front[0]!.maskRanges).toEqual([
    { start: 3, count: 6 },
    { start: 12, count: 6 },
  ]);
});

/** A small deterministic generator, so a failure names its case. */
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

/** Faces shuffled across planes and display layers of several faces, with
 * repeated, in-layer and opposed orders. */
function randomOrder(seed: number): SpatialMeshOrder {
  const next = generator(seed);
  const faceCount = 1 + next(48);
  const planeCount = 1 + next(Math.min(3, faceCount));
  const planes: SpatialPlane[] = Array.from({ length: planeCount }, (_, p) => ({
    faces: [],
    groups: [],
    orders: [],
    witnesses: [],
    normal: ([[0, 0, 1], [1, 0, 0], [0, 0.6, 0.8]] as Point3[])[p]!,
    origin: [p, -p, 2 * p],
  }));
  for (let f = 0; f < faceCount; f++) {
    const p = f < planeCount ? f : next(planeCount);
    planes[p]!.faces.push(f);
    planes[p]!.groups.push(next(1 + next(6)));
  }
  for (const p of planes) {
    const count = next(2 * p.faces.length + 1);
    for (let k = 0; k < count; k++)
      p.orders.push([p.faces[next(p.faces.length)]!, p.faces[next(p.faces.length)]!]);
  }
  return order(planes);
}

/** Per face of a plane, its blockers on each side written out face by face,
 * and which pairs of faces an order relates (either way). */
function expansion(p: SpatialPlane) {
  const layer = new Map(p.faces.map((f, i) => [f, p.groups[i]!]));
  const front = new Map(p.faces.map((f) => [f, new Set<number>()]));
  const back = new Map(p.faces.map((f) => [f, new Set<number>()]));
  const related = new Set<string>();
  for (const [lo, hi] of p.orders) {
    if (layer.get(lo) === layer.get(hi)) continue;
    related.add(`${layer.get(lo)}:${layer.get(hi)}`);
    related.add(`${layer.get(hi)}:${layer.get(lo)}`);
    for (const l of p.faces.filter((f) => layer.get(f) === layer.get(lo)))
      for (const h of p.faces.filter((f) => layer.get(f) === layer.get(hi))) {
        front.get(l)!.add(h);
        back.get(h)!.add(l);
      }
  }
  const sorted = (m: Map<number, Set<number>>) =>
    new Map([...m].map(([f, s]) => [f, [...s].sort((a, b) => a - b)]));
  return {
    front: sorted(front),
    back: sorted(back),
    unrelated: (a: number, b: number) =>
      !related.has(`${layer.get(a)}:${layer.get(b)}`),
  };
}

/** Kahn's sort over faces and their expanded blockers. */
function faceCycle(faces: readonly number[], above: Map<number, number[]>) {
  const indegree = new Map(faces.map((f) => [f, 0]));
  for (const f of faces) for (const b of above.get(f)!) indegree.set(b, indegree.get(b)! + 1);
  const ready = faces.filter((f) => indegree.get(f) === 0);
  for (let i = 0; i < ready.length; i++)
    for (const b of above.get(ready[i]!)!) {
      indegree.set(b, indegree.get(b)! - 1);
      if (indegree.get(b) === 0) ready.push(b);
    }
  return ready.length !== faces.length;
}

it('masks each face with its blockers, and draws it ahead of related faces only', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const model = randomOrder(seed);
    const plan = prepareSpatialDrawPlan(model);
    plan.forEach((p) => {
      const { front, back, unrelated } = expansion(p.plane);
      expect(p.cyclic, `seed ${seed}`).toBe(faceCycle(p.plane.faces, front));
      for (const [side, blockers] of [
        ['front', front],
        ['back', back],
      ] as const) {
        const drawn = p[side].flatMap((g) => g.faces);
        expect([...drawn].sort((a, b) => a - b), `seed ${seed}`).toEqual(
          [...p.plane.faces].sort((a, b) => a - b)
        );
        for (const g of p[side])
          for (const f of g.faces) expect(g.blockers, `seed ${seed}`).toEqual(blockers.get(f));
        // Two faces an order does not relate, or of one layer, keep their face order.
        const at = new Map(drawn.map((f, i) => [f, i]));
        const faces = p.plane.faces;
        for (let i = 0; i < faces.length; i++)
          for (let j = i + 1; j < faces.length; j++)
            if (unrelated(faces[i]!, faces[j]!))
              expect(at.get(faces[i]!)! < at.get(faces[j]!)!, `seed ${seed}`).toBe(
                faces[i]! < faces[j]!
              );
      }
    });
  }
});

it('draws a precreased stack a display layer at a time, though its faces interleave', () => {
  // Eight layers of 64 faces, numbered square by square: every face's
  // neighbours in face order are in other layers.
  const faces = Array.from({ length: 512 }, (_, f) => f);
  const orders: [number, number][] = [];
  // Each square's cell stacks every pair of its faces, as the cell loop writes them.
  for (let square = 0; square < 64; square++)
    for (let lo = 0; lo < 8; lo++)
      for (let hi = lo + 1; hi < 8; hi++) orders.push([8 * square + lo, 8 * square + hi]);
  const stack = { ...plane(faces, orders), groups: faces.map((f) => f % 8) };
  const [p] = prepareSpatialDrawPlan(order([stack]));
  for (const side of ['front', 'back'] as const) {
    expect(p![side]).toHaveLength(8);
    expect(p![side].map((g) => g.faces.length)).toEqual(Array(8).fill(64));
  }
  // The bottom layer is masked by the seven over it, from the front.
  expect(p!.front.find((g) => g.faces.includes(0))!.blockers).toHaveLength(448);
  // Two stacks of two layers whose squares (a face of each of their layers)
  // alternate: a face may not pass the other stack's, which no order relates
  // to it, so each is drawn where it comes.
  const sideBySide = {
    ...stack,
    groups: faces.map((f) => (Math.floor(f / 2) % 2 ? 2 : 0) + (f % 2)),
    orders: faces.flatMap((f): [number, number][] => (f % 2 ? [] : [[f, f + 1]])),
  };
  const [apart] = prepareSpatialDrawPlan(order([sideBySide]));
  for (const side of ['front', 'back'] as const)
    expect(apart![side].flatMap((g) => g.faces)).toEqual(faces);
});

it('detects cycles after display-layer expansion and ignores same-layer witnesses', () => {
  const model = order([
    {
      ...plane(
        [0, 1],
        [
          [0, 1],
          [1, 0],
        ]
      ),
      groups: [0, 0],
    },
    {
      ...plane(
        [2, 3, 4, 5],
        [
          [2, 4],
          [5, 3],
        ]
      ),
      groups: [2, 2, 4, 4],
    },
    plane([6], []),
  ]);
  expect(prepareSpatialDrawPlan(model).map((p) => p.cyclic)).toEqual([
    false,
    true,
    false,
  ]);
});

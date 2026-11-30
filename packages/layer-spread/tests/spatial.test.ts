import { expect, it } from 'vitest';
import {
  spatialLayers,
  spatialPlaneSide,
  spatialVisibility,
  winner,
  visibleFragments,
  pickSpread,
  visibleLine,
  barycentric,
  type SpatialPlane,
  type ProjectedSpread,
  type Point3,
} from '../src/index.js';

function plane(
  faces: number[],
  orders: [number, number][],
  groups = faces
): SpatialPlane {
  return {
    faces,
    orders,
    groups,
    normal: [0, 0, 1],
    origin: [0, 0, 0],
    witnesses: [],
  };
}
const candidate = (face: number, depth: number) => ({
  face,
  depth,
  triangle: face,
});

it('uses the eye relative to each plane, with a deterministic edge-on capture', () => {
  const p = { normal: [0, 0, 1] as Point3, origin: [0, 0, 5] as Point3 };
  expect(spatialPlaneSide(p, [0, 0, 3])).toBe('back');
  expect(spatialPlaneSide(p, [10, 0, 5])).toBe('front');
  expect(spatialPlaneSide(p, [10, 0, 5], 'back')).toBe('back');
});
it('reverses only local relations and keeps physical cross-plane occlusion', () => {
  const planes = [plane([0, 1], [[0, 1]]), plane([2], [])];
  expect(
    winner(
      [candidate(0, 5), candidate(1, 1), candidate(2, 2)],
      spatialVisibility(3, planes, [0, 0, 10])
    )?.face
  ).toBe(2);
  expect(
    winner(
      [candidate(0, 5), candidate(1, 1), candidate(2, 2)],
      spatialVisibility(3, planes, [0, 0, -10])
    )?.face
  ).toBe(0);
});
it('never invents a relation through an absent intermediate face', () => {
  const order = spatialVisibility(
    3,
    [
      plane(
        [0, 1, 2],
        [
          [0, 1],
          [1, 2],
        ]
      ),
    ],
    [0, 0, 10]
  );
  expect(winner([candidate(0, 5), candidate(2, 2)], order)?.face).toBe(0);
});
it('expands zero-angle subdivisions only inside their source plane', () => {
  const order = spatialVisibility(
    4,
    [plane([0, 1, 2], [[0, 2]], [0, 0, 2]), plane([3], [], [0])],
    [0, 0, 10]
  );
  expect(order.above).toEqual([[2], [2], [], []]);
});
it('resolves an all-masked cycle locally even when another plane survives', () => {
  const order = spatialVisibility(
    3,
    [
      plane(
        [0, 1],
        [
          [0, 1],
          [1, 0],
        ]
      ),
      plane([2], []),
    ],
    [0, 0, 10]
  );
  expect(
    winner([candidate(0, 5), candidate(1, 1), candidate(2, 2)], order)?.face
  ).toBe(0);
});

it.each([
  { orders: [[0, 1]], depths: [5, 1, 2], expected: 2 },
  {
    orders: [
      [0, 1],
      [1, 0],
    ],
    depths: [5, 1, 2],
    expected: 0,
  },
  {
    orders: [
      [0, 1],
      [1, 0],
    ],
    depths: [5, 1, 6],
    expected: 2,
  },
])(
  'vector, picking and ink match independent-plane masks: %j',
  ({ orders, depths, expected }) => {
    const positions: Point3[] = depths.flatMap(
      (z) =>
        [
          [0, 0, z],
          [2, 0, z],
          [0, 2, z],
        ] as Point3[]
    );
    const mesh: ProjectedSpread = {
      positions,
      triangles: [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8],
      ],
      triangleFaces: [0, 1, 2],
      visibility: spatialVisibility(
        3,
        [plane([0, 1], orders as [number, number][]), plane([2], [])],
        [0, 0, 10]
      ),
    };
    const point: [number, number] = [0.37, 0.42];
    expect(pickSpread(mesh, point)?.face).toBe(expected);
    const covering = visibleFragments(mesh).filter((f) =>
      f.polygon.slice(2).some((p, i) => {
        const w = barycentric(f.polygon[0], f.polygon[i + 1], p, point);
        return w && Math.min(...w) > -1e-10;
      })
    );
    expect([...new Set(covering.map((f) => f.face))]).toEqual([expected]);
    depths.forEach((z, f) =>
      expect(
        visibleLine(mesh, f, [0.36, 0.42, z], [0.38, 0.42, z]).length > 0
      ).toBe(f === expected)
    );
  }
);
it('refuses cross-plane and missing identities instead of guessing', () => {
  expect(() =>
    spatialVisibility(2, [plane([0], [[0, 1]]), plane([1], [])], [0, 0, 1])
  ).toThrow();
  expect(() => spatialVisibility(2, [plane([0], [])], [0, 0, 1])).toThrow();
});

/** What the mask stands for, face by face: per order on the eye's side, every
 * face of the lower display layer under every face of the upper one. */
function expandedFaces(
  faceCount: number,
  planes: readonly SpatialPlane[],
  eye: Point3
): number[][] {
  const above = Array.from({ length: faceCount }, () => new Set<number>());
  for (const p of planes) {
    const layer = new Map(p.faces.map((f, i) => [f, p.groups[i]!]));
    const back = spatialPlaneSide(p, eye) === 'back';
    for (const order of p.orders) {
      const [lo, hi] = back ? [order[1], order[0]] : order;
      if (layer.get(lo) === layer.get(hi)) continue;
      for (const l of p.faces.filter((f) => layer.get(f) === layer.get(lo)))
        for (const h of p.faces.filter((f) => layer.get(f) === layer.get(hi)))
          above[l]!.add(h);
    }
  }
  return above.map((s) => [...s].sort((a, b) => a - b));
}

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

/** Faces shuffled across planes and layers, with repeated, in-layer and
 * opposed orders, as cells that share faces write them. */
function randomPlanes(seed: number): { faceCount: number; planes: SpatialPlane[] } {
  const next = generator(seed);
  const faceCount = 1 + next(40);
  const ids = Array.from({ length: faceCount }, (_, f) => f);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = next(i + 1);
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  const planeCount = 1 + next(Math.min(3, faceCount));
  const planes: SpatialPlane[] = [];
  ids.forEach((face, i) => {
    const p = i < planeCount ? i : next(planeCount);
    planes[p] ??= {
      faces: [],
      groups: [],
      orders: [],
      witnesses: [],
      normal: [[0, 0, 1], [1, 0, 0], [0, 0.6, 0.8]][p] as Point3,
      origin: [p, -p, 2 * p],
    };
    planes[p]!.faces.push(face);
    planes[p]!.groups.push(100 * p + next(1 + next(6)));
  });
  for (const p of planes) {
    const orders = next(3 * p.faces.length + 1);
    for (let k = 0; k < orders; k++)
      p.orders.push([p.faces[next(p.faces.length)]!, p.faces[next(p.faces.length)]!]);
  }
  return { faceCount, planes };
}

it('is the face-by-face expansion of its display layers, from either side of every plane', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const { faceCount, planes } = randomPlanes(seed);
    for (const eye of [
      [0, 0, 10],
      [0, 0, -10],
      [9, -3, 1],
      [-4, 7, -6],
    ] as Point3[]) {
      const order = spatialVisibility(faceCount, planes, eye);
      expect(order.above, `seed ${seed}`).toEqual(
        expandedFaces(faceCount, planes, eye)
      );
      expect(order.planeOf).toEqual(
        Array.from({ length: faceCount }, (_, f) =>
          planes.findIndex((p) => p.faces.includes(f))
        )
      );
    }
  }
});

it('gives the faces of one display layer one shared list', () => {
  const order = spatialVisibility(
    5,
    [plane([0, 1, 2, 3, 4], [[0, 3]], [7, 7, 7, 9, 9])],
    [0, 0, 10]
  );
  expect(order.above).toEqual([[3, 4], [3, 4], [3, 4], [], []]);
  expect(order.above[1]).toBe(order.above[0]);
  expect(order.above[2]).toBe(order.above[0]);
  expect(order.above[4]).toBe(order.above[3]);
});

/** `layers` display layers of `size` faces in one plane, each above the one
 * before it, the pair repeated by `cells` cells. */
function stackedLayers(layers: number, size: number, cells: number): SpatialPlane {
  const faces = Array.from({ length: layers * size }, (_, f) => f);
  const orders: [number, number][] = [];
  for (let c = 0; c < cells; c++)
    for (let l = 1; l < layers; l++)
      orders.push([(l - 1) * size + (c % size), l * size + (c % size)]);
  return plane(faces, orders, faces.map((f) => Math.floor(f / size)));
}

it('works in display layers: a precreased stack costs its layers, not their faces’ pairs', () => {
  // Eight layers of 512 faces, each next pair stacked by 512 cells: 940
  // million face pairs written one by one, against 3,584 entries held.
  const layered = stackedLayers(8, 512, 512);
  const order = spatialVisibility(4096, [layered], [0, 0, 10]);
  expect(new Set(order.above).size).toBe(8);
  expect(order.above[0]).toEqual(
    Array.from({ length: 512 }, (_, i) => 512 + i)
  );
  expect(order.above[4095]).toEqual([]);
  expect(spatialVisibility(4096, [layered], [0, 0, -10]).above[4095]).toEqual(
    Array.from({ length: 512 }, (_, i) => 3072 + i)
  );
});

/** One face and a display layer of `n` faces in one plane, numbered from
 * `first`: the face `under` the layer puts n entries in the front's lists and
 * one in the back's; `over` it, one in the front's and n in the back's. */
function faceAndLayer(
  first: number,
  n: number,
  face: 'under' | 'over',
  normal: Point3 = [0, 0, 1]
): SpatialPlane {
  const faces = Array.from({ length: n + 1 }, (_, i) => first + i);
  return {
    ...plane(
      faces,
      [face === 'under' ? [first, first + 1] : [first + 1, first]],
      faces.map((f) => (f === first ? 0 : 1))
    ),
    normal,
  };
}

/** The entries an eye's lists hold: each list once, however many faces share it. */
const entries = (above: readonly number[][]) =>
  [...new Set(above)].reduce((n, list) => n + list.length, 0);

it('holds its budget in entries, on each plane’s larger side, so one eye admits every eye', () => {
  // The larger side on the front (`under`) and on the back (`over`).
  for (const face of ['under', 'over'] as const)
    for (const eye of [
      [0, 0, 10],
      [0, 0, -10],
    ] as Point3[]) {
      const admitted = spatialVisibility(
        250_001,
        [faceAndLayer(0, 250_000, face)],
        eye
      );
      const front = eye[2] > 0;
      expect(entries(admitted.above), `${face} ${eye}`).toBe(
        front === (face === 'under') ? 250_000 : 1
      );
      expect(
        () => spatialVisibility(250_002, [faceAndLayer(0, 250_001, face)], eye),
        `${face} ${eye}`
      ).toThrow('Spatial visibility exceeds mask budget');
    }
  // A pair repeated by many cells is held once.
  expect(() =>
    spatialVisibility(1_000, [stackedLayers(2, 500, 100_000)], [0, 0, 10])
  ).not.toThrow();
});

it('adds up its planes’ larger sides, since one eye can see each plane from its larger side', () => {
  // The first plane holds its most on the back, the second on the front: the
  // eye that sees the first from behind and the second from in front builds
  // both. Each plane alone is half the budget.
  const planes = (n: number) => [
    faceAndLayer(0, 125_000, 'over', [0, 0, 1]),
    faceAndLayer(125_001, n, 'under', [1, 0, 0]),
  ];
  const eyes: Point3[] = [
    [10, 0, 10],
    [-10, 0, 10],
    [10, 0, -10],
    [-10, 0, -10],
  ];
  for (const eye of eyes) {
    const admitted = spatialVisibility(250_002, planes(125_000), eye);
    if (eye[0] > 0 && eye[2] < 0) expect(entries(admitted.above)).toBe(250_000);
    expect(
      () => spatialVisibility(250_003, planes(125_001), eye),
      `${eye}`
    ).toThrow('Spatial visibility exceeds mask budget');
  }
});

/** Whether the faces' expanded blockers close a cycle (Kahn's sort). */
function faceCycle(faces: readonly number[], above: readonly number[][]): boolean {
  const indegree = new Map(faces.map((f) => [f, 0]));
  for (const f of faces) for (const b of above[f]!) indegree.set(b, indegree.get(b)! + 1);
  const ready = faces.filter((f) => indegree.get(f) === 0);
  for (let i = 0; i < ready.length; i++)
    for (const b of above[ready[i]!]!) {
      indegree.set(b, indegree.get(b)! - 1);
      if (indegree.get(b) === 0) ready.push(b);
    }
  return ready.length !== faces.length;
}

it('says per plane whether its blockers close a cycle, as the expanded faces’ do', () => {
  let cycles = 0,
    all = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const { faceCount, planes } = randomPlanes(seed);
    const order = spatialVisibility(faceCount, planes, [0, 0, 10]);
    const expanded = expandedFaces(faceCount, planes, [0, 0, 10]);
    expect(order.planeCyclic, `seed ${seed}`).toEqual(
      planes.map((p) => faceCycle(p.faces, expanded))
    );
    cycles += order.planeCyclic!.filter(Boolean).length;
    all += planes.length;
  }
  // Both answers occur.
  expect(cycles).toBeGreaterThan(0);
  expect(cycles).toBeLessThan(all);
});

it('gives the mask’s display layers without its budget, refusing what it refuses', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const { faceCount, planes } = randomPlanes(seed);
    const { planes: layers, planeOf, layerOf } = spatialLayers(faceCount, planes);
    const order = spatialVisibility(faceCount, planes, [0, 0, 10]);
    expect(planeOf).toEqual(order.planeOf);
    layers.forEach((plane, p) => {
      expect(plane.cyclic).toBe(order.planeCyclic![p]);
      expect(plane.members.flat().sort((a, b) => a - b)).toEqual(
        [...planes[p]!.faces].sort((a, b) => a - b)
      );
      plane.members.forEach((faces, layer) => faces.forEach((f) => expect(layerOf[f]).toBe(layer)));
      // A face's list is its layer's upper layers' faces from the front, and
      // the layers that have it among theirs from the back.
      const back = spatialPlaneSide(planes[p]!, [0, 0, 10]) === 'back';
      for (const f of planes[p]!.faces) {
        const layer = layerOf[f]!;
        const blockers = back
          ? plane.upper.flatMap((ups, lower) => (ups.has(layer) ? [lower] : []))
          : [...plane.upper[layer]!];
        expect(order.above[f]).toEqual(
          blockers.flatMap((l) => plane.members[l]!).sort((a, b) => a - b)
        );
      }
    });
  }
  // An order at a later plane's face, and at an earlier one's, either way round.
  expect(() => spatialLayers(2, [plane([0], [[0, 1]]), plane([1], [])])).toThrow('Order crosses source planes');
  for (const orders of [[[0, 1]], [[1, 0]]] as [number, number][][]) {
    expect(() => spatialLayers(2, [plane([0], []), plane([1], orders)])).toThrow('Order crosses source planes');
    expect(() => spatialVisibility(2, [plane([0], []), plane([1], orders)], [0, 0, 10])).toThrow(
      'Order crosses source planes'
    );
  }
  expect(() => spatialLayers(2, [plane([0], [])])).toThrow('Missing spatial face');
  // No budget: more entries than the mask may hold.
  expect(spatialLayers(250_002, [faceAndLayer(0, 250_001, 'under')]).planes[0]!.frontEntries).toBe(250_001);
});

it('skips the vector fallback on a plane whose blockers close no cycle, which has nothing for it', () => {
  // A stack of three on the table, offset so each covers part of the next,
  // and a lone face standing; then the same with a cycle on the table.
  const square = (x: number, y: number, z: number): Point3[] => [
    [x, y, z],
    [x + 2, y, z],
    [x + 2, y + 2, z],
    [x, y + 2, z],
  ];
  const positions = [...square(0, 0, 1), ...square(1, 0.5, 2), ...square(0.5, 1, 3), ...square(4, 0, 1)];
  const triangles = [0, 1, 2, 3].flatMap((q) => [
    [4 * q, 4 * q + 1, 4 * q + 2],
    [4 * q, 4 * q + 2, 4 * q + 3],
  ]) as [number, number, number][];
  for (const orders of [
    [[0, 1], [1, 2]],
    [[0, 1], [1, 2], [2, 0]],
  ] as [number, number][][]) {
    const visibility = spatialVisibility(4, [plane([0, 1, 2], orders), plane([3], [])], [0, 0, 10]);
    const mesh: ProjectedSpread = {
      positions,
      triangles,
      triangleFaces: [0, 0, 1, 1, 2, 2, 3, 3],
      visibility,
    };
    const every = { ...mesh, visibility: { ...visibility, planeCyclic: undefined } };
    expect(visibility.planeCyclic).toEqual([orders.length === 3, false]);
    expect(visibleFragments(mesh)).toEqual(visibleFragments(every));
  }
});

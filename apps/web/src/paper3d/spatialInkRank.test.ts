import { describe, expect, it } from 'vitest';
import type { SpatialPlane } from '@oristudio/layer-spread';
import { spatialDrawSchedule } from './spatialDrawPlan';
import {
  spatialInkSchedule,
  spatialMaskRuns,
  spatialRankFields,
  type SpatialInkOwnerWork,
} from './spatialInkRank';

/** One plane of one-face layers, `orders` lower first, each face `size` triangles. */
function fields(faceCount: number, orders: [number, number][], size = 1) {
  const plane: SpatialPlane = {
    faces: Array.from({ length: faceCount }, (_, f) => f),
    groups: Array.from({ length: faceCount }, (_, f) => f),
    orders,
    normal: [0, 0, 1],
    origin: [0, 0, 0],
    witnesses: [],
  };
  const schedule = spatialDrawSchedule(faceCount, [plane]);
  const result = spatialRankFields(schedule, Array<number>(faceCount).fill(size));
  /** Each layer's test on `side`, by its own mask. */
  const testOf = (side: 0 | 1) =>
    Array.from({ length: faceCount }, (_, layer) => {
      const group = schedule[0]![side === 0 ? 'front' : 'back'].groups.find((g) =>
        g.faces.includes(layer)
      )!;
      return result.tests[0]![side]![group.mask];
    });
  return { ...result, front: testOf(0), back: testOf(1) };
}

const chain = (n: number) =>
  Array.from({ length: n }, (_, a) =>
    Array.from({ length: n - a - 1 }, (_, i) => [a, a + i + 1] as [number, number])
  ).flat();

describe('the ink’s rank fields', () => {
  it('lets each layer of a stack test one field, from either side', () => {
    const { front, back, fields: all } = fields(3, chain(3), 2);
    expect(all).toEqual([
      {
        plane: 0,
        draws: [
          { layers: [0], value: 1 },
          { layers: [1], value: 2 },
          { layers: [2], value: 3 },
        ],
        triangles: 6,
      },
      {
        plane: 0,
        draws: [
          { layers: [2], value: 1 },
          { layers: [1], value: 2 },
          { layers: [0], value: 3 },
        ],
        triangles: 6,
      },
    ]);
    // Shown at or under the rank its blockers start from; the top has none.
    expect(front).toEqual([{ field: 0, ref: 1 }, { field: 0, ref: 2 }, null]);
    expect(back).toEqual([null, { field: 1, ref: 2 }, { field: 1, ref: 1 }]);
  });

  it('keeps the mask of a layer whose blockers are not the top of its component', () => {
    // 0 under 1 under 2, and nothing puts 2 over 0: 0's blockers are 1 alone.
    const { front, back } = fields(3, [
      [0, 1],
      [1, 2],
    ]);
    expect(front).toEqual([null, { field: 0, ref: 2 }, null]);
    expect(back).toEqual([null, { field: 1, ref: 2 }, null]);
  });

  it('counts each component on its own, drawing nothing of another into its field', () => {
    // Stacks {0, 2} and {1, 3, 4}, interleaved in layer order.
    const { front, fields: all } = fields(5, [
      [0, 2],
      [1, 3],
      [1, 4],
      [3, 4],
    ]);
    expect(front).toEqual([
      { field: 0, ref: 1 },
      { field: 1, ref: 1 },
      null,
      { field: 1, ref: 2 },
      null,
    ]);
    expect(all[0]!.draws.flatMap((d) => d.layers)).toEqual([0, 2]);
    expect(all[1]!.draws.flatMap((d) => d.layers)).toEqual([1, 3, 4]);
  });

  it('counts a mask’s index runs by its layers’ places on the GPU', () => {
    // Layers laid out 4, 0, 3, 1, 2.
    const position = [1, 3, 4, 2, 0];
    expect(spatialMaskRuns([], position)).toBe(0);
    expect(spatialMaskRuns([0, 4], position)).toBe(1);
    expect(spatialMaskRuns([1, 2, 3], position)).toBe(1);
    expect(spatialMaskRuns([4, 3], position)).toBe(2);
    expect(spatialMaskRuns([0, 1, 2, 3, 4], position)).toBe(1);
  });

  it('gives a cyclic plane none', () => {
    const { front, back, fields: all } = fields(3, [...chain(3), [2, 0]]);
    expect([...front, ...back].every((t) => t === null)).toBe(true);
    expect(all).toEqual([]);
  });

  it('covers thirty ranks a field, writing 31 over them', () => {
    const { front, fields: all } = fields(35, chain(35));
    // Blockers from rank 30 still test the first band's field; from 31, the next.
    expect(front[29]).toEqual({ field: 0, ref: 30 });
    expect(front[30]).toEqual({ field: 1, ref: 1 });
    expect(front[33]).toEqual({ field: 1, ref: 4 });
    expect(all[0]!.draws).toHaveLength(31);
    expect(all[0]!.draws.at(-1)).toEqual({ layers: [30, 31, 32, 33, 34], value: 31 });
    expect(all[0]!.triangles).toBe(35);
    expect(all[1]!.draws).toEqual(
      [30, 31, 32, 33, 34].map((l, i) => ({ layers: [l], value: i + 1 }))
    );
    expect(all[1]!.triangles).toBe(5);
  });
});

/** An owner on `plane` whose masks draw `masks`, one index run each, and
 * which may test `fields`. */
const owner = (
  plane: number,
  masks: [number, number],
  fields: [number, number] = [-1, -1]
): SpatialInkOwnerWork => ({
  plane,
  masks,
  runs: [1, 1],
  fields,
});
/** Fields of these triangles, each drawn in one call. */
const loads = (...triangles: number[]) =>
  triangles.map((t) => ({ triangles: t, draws: [{ layers: [0], value: 1 }] }));

describe('the ink’s schedule', () => {
  const x = owner(0, [10, 10], [0, 0]);
  it('loads a field once for a window of runs, past runs that load nothing', () => {
    const u = owner(0, [5, 7]);
    const z = owner(1, [3, 3]);
    const { rank, work } = spatialInkSchedule([[x], [u], [x], [z], [x]], loads(12, 12), 2);
    expect(work).toEqual([
      [12 + 5, 12 + 7],
      [3, 3],
    ]);
    expect(rank.map((r) => r[0])).toEqual([true, false, true, false, true]);
  });

  it('ends a window at a run of another plane that may load a field, on either side', () => {
    for (const y of [owner(1, [1, 1], [1, -1]), owner(1, [1, 1], [-1, 1])]) {
      const { work } = spatialInkSchedule([[x], [x], [y], [x], [x]], loads(12, 4), 2);
      expect(work[0]).toEqual([24, 24]);
    }
  });

  it('ends a window at a run of its plane testing another field on its side, not the other', () => {
    const other = owner(0, [10, 10], [1, 0]);
    const { work } = spatialInkSchedule([[x], [x], [other], [x], [x]], loads(12, 12), 1);
    // Front: field 0 for two runs, field 1 for one (its mask, 10, is less),
    // field 0 again; back: one window of five runs.
    expect(work[0]).toEqual([12 + 10 + 12, 12]);
  });

  it('keeps the masks where they draw no more triangles than the field', () => {
    const y = owner(0, [10, 10], [0, 1]);
    const { rank, work } = spatialInkSchedule([[y], [y]], loads(20, 19), 1);
    expect(work[0]).toEqual([20, 19]);
    expect(rank).toEqual([
      [false, true],
      [false, true],
    ]);
  });

  it('keeps the masks where the field takes more draw calls', () => {
    // Three runs, a clear and one index run each: six calls. A field of six
    // layers takes seven, of five six.
    const field = (layers: number) => ({
      triangles: 1,
      draws: Array.from({ length: layers }, (_, i) => ({ layers: [i], value: i + 1 })),
    });
    for (const [layers, takes] of [
      [6, false],
      [5, true],
    ] as const) {
      const { rank, work } = spatialInkSchedule([[x], [x], [x]], [field(layers)], 1);
      expect(rank.every((r) => r[0] === takes)).toBe(true);
      expect(work[0]![0]).toBe(takes ? 1 : 30);
    }
  });

  it('masks a run of several owners with each one’s mask, on its own plane', () => {
    const hinge = [owner(0, [1, 2], [0, 0]), owner(1, [3, 4], [1, 1])];
    const { rank, work } = spatialInkSchedule([hinge], loads(0, 0), 2);
    expect(work).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(rank).toEqual([[false, false]]);
  });
});

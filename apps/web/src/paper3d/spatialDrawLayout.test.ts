import { expect, it } from 'vitest';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import { precreasedStacks } from './spatialFrameEmulator.testSupport';

it('moves whole faces, keeping each one’s triangles in their order', () => {
  const { order, mesh } = precreasedStacks(3, [
    { columns: 2, layers: 3 },
    { columns: 2, layers: 2 },
  ]);
  const laid = spatialDrawLayout(order, mesh.faceIndices);
  expect(laid.faceIndices).toHaveLength(mesh.faceIndices.length);
  const covered = new Set<number>();
  order.ranges.forEach((range, face) => {
    const moved = laid.order.ranges[face]!;
    expect(moved.faceIndexCount).toBe(range.faceIndexCount);
    expect({ edgeStart: moved.edgeStart, edgeCount: moved.edgeCount }).toEqual({
      edgeStart: range.edgeStart,
      edgeCount: range.edgeCount,
    });
    expect(
      Array.from(
        laid.faceIndices.subarray(moved.faceIndexStart, moved.faceIndexStart + moved.faceIndexCount)
      )
    ).toEqual(
      Array.from(
        mesh.faceIndices.subarray(range.faceIndexStart, range.faceIndexStart + range.faceIndexCount)
      )
    );
    for (let i = 0; i < moved.faceIndexCount; i++) covered.add(moved.faceIndexStart + i);
    for (let t = 0; t < moved.faceIndexCount / 3; t++)
      expect(laid.order.triangleFaces[moved.faceIndexStart / 3 + t]).toBe(face);
  });
  expect(covered.size).toBe(mesh.faceIndices.length);
  // The CPU's own copy is untouched.
  expect(laid.order.planes).toBe(order.planes);
  expect(laid.order.edgeFaces).toBe(order.edgeFaces);
});

it('lays each display layer out whole, bottom first, its faces in face order', () => {
  const { order, mesh } = precreasedStacks(2, [{ columns: 3, layers: 4 }]);
  const laid = spatialDrawLayout(order, mesh.faceIndices);
  const plane = order.planes[0]!;
  const byStart = [...plane.faces].sort(
    (a, b) => laid.order.ranges[a]!.faceIndexStart - laid.order.ranges[b]!.faceIndexStart
  );
  const layerOf = new Map(plane.faces.map((f, i) => [f, plane.groups[i]!]));
  // Layers 0 to 3 bottom up, six faces each, in face order within a layer.
  expect(byStart.map((f) => layerOf.get(f))).toEqual([0, 1, 2, 3].flatMap((l) => Array(6).fill(l)));
  for (let l = 0; l < 4; l++) {
    const faces = byStart.slice(6 * l, 6 * l + 6);
    expect(faces).toEqual([...faces].sort((a, b) => a - b));
  }
  // So a layer's blockers are one run on either side: the layers over it, or under it.
  for (const p of prepareSpatialDrawPlan(laid.order))
    for (const side of ['front', 'back'] as const)
      for (const group of p[side]) expect(group.maskRanges.length).toBeLessThanOrEqual(1);
});

it('lays a plane out a stack at a time, each bottom first, whatever its layers’ numbers', () => {
  // Two stacks side by side, turned over, so each one's first layer by
  // number is its top: layers 0–2 (2 at the bottom) and 3–4 (4 at the bottom).
  const { order, mesh } = precreasedStacks(2, [
    { columns: 2, layers: 3 },
    { columns: 1, layers: 2 },
  ]);
  const flipped = {
    ...order,
    planes: order.planes.map((p) => ({
      ...p,
      orders: p.orders.map(([lo, hi]) => [hi, lo] as [number, number]),
    })),
  };
  const laid = spatialDrawLayout(flipped, mesh.faceIndices);
  const plane = flipped.planes[0]!;
  const layerOf = new Map(plane.faces.map((f, i) => [f, plane.groups[i]!]));
  const layers = [...plane.faces]
    .sort((a, b) => laid.order.ranges[a]!.faceIndexStart - laid.order.ranges[b]!.faceIndexStart)
    .map((f) => layerOf.get(f)!)
    .filter((layer, i, all) => layer !== all[i - 1]);
  expect(layers).toEqual([2, 1, 0, 4, 3]);
});

it('places the layers of a cycle too, after the ones it can sort', () => {
  const { order, mesh } = precreasedStacks(2, [{ columns: 2, layers: 3 }], { cycle: true });
  const laid = spatialDrawLayout(order, mesh.faceIndices);
  const starts = order.ranges
    .map((_, f) => laid.order.ranges[f]!.faceIndexStart)
    .sort((a, b) => a - b);
  expect(starts).toEqual(order.ranges.map((_, f) => 6 * f));
});

it('refuses ranges that leave triangles out', () => {
  const { order, mesh } = precreasedStacks(1, [{ columns: 1, layers: 2 }]);
  const padded = new Uint32Array(mesh.faceIndices.length + 3);
  padded.set(mesh.faceIndices);
  expect(() => spatialDrawLayout(order, padded)).toThrow('Spatial ranges do not cover the mesh');
});

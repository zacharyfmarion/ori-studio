import { describe, expect, it } from 'vitest';
import { cpPatchMovedVertexCenters, cpPointsToScene } from './cpPointsToScene';
import { applyAffine, translationMatrix, type CpAffineMatrix } from './cpSnapshotToScene';
import type { ModelPoint, PointGeometry, Rgba } from '../renderer/types';

const PF: Rgba = [1, 0, 0, 1];
const PS: Rgba = [0, 0, 0, 1];
const VF: Rgba = [0.9, 0.9, 0.8, 0.72];
const VS: Rgba = [0.5, 0.5, 0.5, 1];

const CS: Rgba = [0.2, 0.7, 0.7, 1];
const NF: Rgba = [0.84, 0.66, 0.36, 1];
const NS: Rgba = [0.1, 0.1, 0.1, 1];

const style = {
  pointSize: 1,
  pointFill: PF,
  pointStroke: PS,
  vertexFill: VF,
  vertexStroke: VS,
  circleStroke: CS,
  pinnedFill: NF,
  pinnedStroke: NS,
};

describe('cpPointsToScene', () => {
  // Float32Array rounds values like 1.6/0.9; compare with tolerance.
  const closeToAll = (actual: Float32Array, expected: number[]) => {
    expect(actual).toHaveLength(expected.length);
    expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 5));
  };

  it('packs points then vertices with their radii and colours', () => {
    const geo = cpPointsToScene([{ x: 1, y: 2 }], [{ x: 3, y: 4 }], [], style);
    expect(geo.count).toBe(2);
    expect(Array.from(geo.center)).toEqual([1, 2, 3, 4]);
    // point radius = pointSize*2, vertex radius = pointSize*1.6
    closeToAll(geo.radius, [2, 1.6]);
    closeToAll(geo.fill.slice(0, 4), [1, 0, 0, 1]);
    closeToAll(geo.fill.slice(4, 8), [0.9, 0.9, 0.8, 0.72]);
    closeToAll(geo.stroke.slice(4, 8), [0.5, 0.5, 0.5, 1]);
  });

  it('scales radii with point size', () => {
    const geo = cpPointsToScene([{ x: 0, y: 0 }], [{ x: 0, y: 0 }], [], { ...style, pointSize: 2 });
    closeToAll(geo.radius, [4, 3.2]);
  });

  it('appends circles as transparent-fill rings after points and vertices', () => {
    const geo = cpPointsToScene(
      [{ x: 1, y: 1 }],
      [{ x: 2, y: 2 }],
      [{ center: { x: 9, y: 9 }, radius: 40 }],
      style
    );
    expect(geo.count).toBe(3);
    // circle is the 3rd instance
    expect(Array.from(geo.center.slice(4, 6))).toEqual([9, 9]);
    closeToAll(geo.radius.slice(2, 3), [40]);
    closeToAll(geo.fill.slice(8, 12), [0, 0, 0, 0]); // transparent fill
    closeToAll(geo.stroke.slice(8, 12), [...CS]);
  });

  it('handles an empty document', () => {
    const geo = cpPointsToScene([], [], [], style);
    expect(geo.count).toBe(0);
    expect(geo.center).toHaveLength(0);
  });

  it('flags markers (points, vertices) screen-space and circles world-space', () => {
    const geo = cpPointsToScene(
      [{ x: 0, y: 0 }],
      [{ x: 1, y: 1 }],
      [{ center: { x: 9, y: 9 }, radius: 40 }],
      style
    );
    // point + vertex are constant-screen markers (1); circle scales with zoom (0)
    expect(Array.from(geo.screenSpace)).toEqual([1, 1, 0]);
  });

  it('recolours selected points and circle rings, never vertices', () => {
    const SEL: Rgba = [0, 0, 1, 1];
    const geo = cpPointsToScene(
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      [{ x: 2, y: 2 }],
      [{ center: { x: 9, y: 9 }, radius: 40 }],
      style,
      {
        pointIdx: new Set([1]),
        circleIdx: new Set([0]),
        color: SEL,
      }
    );
    // point 0 unselected keeps its fill; point 1 selected takes the accent
    closeToAll(geo.fill.slice(0, 4), [...PF]);
    closeToAll(geo.fill.slice(4, 8), [...SEL]);
    closeToAll(geo.stroke.slice(4, 8), [...SEL]);
    // vertex (instance index 2) is derived — always base style, never accent
    closeToAll(geo.fill.slice(8, 12), [...VF]);
    closeToAll(geo.stroke.slice(8, 12), [...VS]);
    // circle (instance index 3) keeps transparent fill, ring takes accent
    closeToAll(geo.fill.slice(12, 16), [0, 0, 0, 0]);
    closeToAll(geo.stroke.slice(12, 16), [...SEL]);
  });
});

describe('pinned vertices', () => {
  const SEL: Rgba = [0, 1, 0, 1];
  // Float32Array rounds, as the suite above notes.
  const rgbaAt = (buffer: Float32Array, index: number, expected: Rgba) =>
    expected.forEach((value, offset) => expect(buffer[index * 4 + offset]).toBeCloseTo(value, 5));
  const vertices = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ];

  it('draws a pinned vertex in the pin colour, larger than an ordinary one', () => {
    const geometry = cpPointsToScene([], vertices, [], style, {
      pointIdx: new Set(),
      circleIdx: new Set(),
      pinnedIdx: new Set([1]),
      color: SEL,
    });
    rgbaAt(geometry.fill, 0, VF);
    rgbaAt(geometry.fill, 1, NF);
    rgbaAt(geometry.stroke, 1, NS);
    expect(geometry.radius[1]).toBeGreaterThan(geometry.radius[0]);
  });

  it('lets the grab highlight win where a vertex is both', () => {
    // The grab highlight answers "what will this press do", which outranks
    // "this one is held" — and on a pinned vertex the press does nothing, which
    // the cursor says.
    const geometry = cpPointsToScene([], vertices, [], style, {
      pointIdx: new Set(),
      circleIdx: new Set(),
      vertexIdx: new Set([1]),
      pinnedIdx: new Set([1]),
      color: SEL,
    });
    rgbaAt(geometry.fill, 1, SEL);
  });
});

describe('vertices hidden with the aux lines', () => {
  const SEL: Rgba = [0, 1, 0, 1];
  const rgbaAt = (buffer: Float32Array, index: number, expected: Rgba) =>
    expected.forEach((value, offset) => expect(buffer[index * 4 + offset]).toBeCloseTo(value, 5));
  const vertices = [
    { x: 3, y: 4 },
    { x: 5, y: 6 },
    { x: 7, y: 8 },
  ];

  it('leaves a hidden vertex’s slot empty, and every other index where it was', () => {
    const geometry = cpPointsToScene([{ x: 1, y: 2 }], vertices, [], style, {
      pointIdx: new Set(),
      circleIdx: new Set(),
      hiddenVertexIdx: new Set([1]),
      color: SEL,
    });
    expect(geometry.count).toBe(4);
    // Slot 2 is vertex 1, after the point and vertex 0: no size and no ink.
    expect(geometry.radius[2]).toBe(0);
    rgbaAt(geometry.fill, 2, [0, 0, 0, 0]);
    rgbaAt(geometry.stroke, 2, [0, 0, 0, 0]);
    expect(Array.from(geometry.center)).toEqual([1, 2, 3, 4, 0, 0, 7, 8]);
    rgbaAt(geometry.fill, 1, VF);
    rgbaAt(geometry.fill, 3, VF);
  });
});

describe('a move preview patched to another matrix', () => {
  const points = [
    { x: 1, y: 2 },
    { x: -3, y: 0.5 },
  ];
  // Thirds and tenths, so the f32 narrowing has something to round.
  const vertices = Array.from({ length: 12 }, (_, j) => ({ x: j / 3, y: 1 - j / 10 }));
  const circles = [{ center: { x: 0.2, y: 0.4 }, radius: 0.75 }];
  // Moving, as the canvas decides it: some vertices, hidden ones among them.
  const moving = new Set([0, 3, 4, 7, 11]);
  const hidden = new Set([4, 9]);
  const selection = {
    pointIdx: new Set([1]),
    circleIdx: new Set([0]),
    vertexIdx: new Set([3]),
    pinnedIdx: new Set([7]),
    hiddenVertexIdx: hidden,
    color: [0.1, 0.8, 0.3, 1] as Rgba,
  };
  const build = (matrix: CpAffineMatrix) =>
    cpPointsToScene(
      points,
      vertices.map((v, j) => (moving.has(j) ? applyAffine(matrix, v.x, v.y) : v)),
      circles,
      style,
      selection
    );
  const bytesOf = (scene: PointGeometry) =>
    (['center', 'radius', 'screenSpace', 'fill', 'stroke'] as const).map((key) =>
      Array.from(new Uint8Array(scene[key].buffer))
    );
  const c = Math.cos(1.1) * 1.3;
  const s = Math.sin(1.1) * 1.3;
  const MATRICES: CpAffineMatrix[] = [
    translationMatrix({ x: 0.1, y: -2 / 3 }),
    [c, -s, s, c, 7.25, 1 / 7],
  ];

  it('comes out byte for byte as building with that matrix does', () => {
    const moved = [...moving].filter((j) => !hidden.has(j));
    for (const from of MATRICES) {
      for (const to of MATRICES) {
        if (from === to) continue;
        const patched = build(from);
        cpPatchMovedVertexCenters(patched, points.length, vertices, moved, to);
        expect(bytesOf(patched)).toEqual(bytesOf(build(to)));
      }
    }
  });

  it('leaves a hidden vertex slot empty, as the build does', () => {
    const scene = build(MATRICES[0]);
    const at = (points.length + 4) * 2;
    expect(Array.from(scene.center.slice(at, at + 2))).toEqual([0, 0]);
    // A moving dot did move, so the comparison above is not vacuous.
    const v: ModelPoint = vertices[3];
    expect(scene.center[(points.length + 3) * 2]).not.toBe(Math.fround(v.x));
  });
});

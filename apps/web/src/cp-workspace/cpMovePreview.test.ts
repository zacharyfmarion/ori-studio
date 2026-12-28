import { describe, expect, it } from 'vitest';
import type { CpGeometryTransport } from '../engine/oristudioCpGeometry';
import { HINT_MOUNTAIN, HINT_NONE } from '../lib/foldAngle';
import { cpGeometryStrokesToScene } from './adapters/cpGeometryToScene';
import type { CpLineAppearance } from './adapters/cpLineStyle';
import { cpPointsToScene } from './adapters/cpPointsToScene';
import {
  applyAffine,
  translationMatrix,
  type CpAffineMatrix,
  type CpTransformPreview,
} from './adapters/cpSnapshotToScene';
import {
  createCpMovePreview,
  type CpMovePreviewBuild,
  type CpMovePreviewScene,
} from './cpMovePreview';
import type { CpRenderer } from './renderer/CpRenderer';
import type {
  InstanceRun,
  ModelPoint,
  PointGeometry,
  Rgba,
  StrokeGeometry,
} from './renderer/types';

// A small pattern with what makes slots differ from lines: paint layers (Cyan3
// under the rest) and hinted creases, whose overlays follow the creases.
const LINES = 40;
const endpoints = new Float64Array(LINES * 4);
const attr = new Int32Array(LINES * 5);
for (let i = 0; i < LINES; i++) {
  endpoints.set([i / 3, i % 5, i / 3 + 1.5, (i % 5) + 2 / 7], i * 4);
  attr[i * 5] = i % 4;
  attr[i * 5 + 4] = i % 7 === 0 ? HINT_MOUNTAIN : HINT_NONE;
}
const transport = { segEndpoints: endpoints, segAttr: attr } as unknown as CpGeometryTransport;
const appearanceFor = (name: string): CpLineAppearance => ({
  color: [name.length / 10, name.charCodeAt(0) / 255, 0.5, 1],
  dashSlot: 0,
  layer: name === 'Cyan3' ? 0 : 1,
});

const points: ModelPoint[] = [{ x: 9, y: 9 }];
const vertices: ModelPoint[] = Array.from({ length: LINES * 2 }, (_, k) => ({
  x: endpoints[k * 2],
  y: endpoints[k * 2 + 1],
}));
// Two of the moving lines' ends (1, 6) and one still one (9).
const hidden = new Set([1, 6, 9]);
const ink: Rgba = [0.5, 0.5, 0.5, 1];
const style = {
  pointSize: 1,
  pointFill: ink,
  pointStroke: ink,
  vertexFill: ink,
  vertexStroke: ink,
  circleStroke: ink,
  pinnedFill: ink,
  pinnedStroke: ink,
};

/** What the canvas's own builder does, on this pattern: vertex `k` is line `k >> 1`'s end. */
const build: CpMovePreviewBuild = (move) => {
  const strokes = cpGeometryStrokesToScene(transport, appearanceFor, [], undefined, move);
  const moved: number[] = [];
  const placed = vertices.map((v, k) => {
    if (!move.ids.has((k >> 1) + 1)) return v;
    if (!hidden.has(k)) moved.push(k);
    return applyAffine(move.matrix, v.x, v.y);
  });
  return {
    strokes: strokes.strokes,
    strokeMoves: { transport, moves: strokes.moves },
    points: cpPointsToScene(points, placed, [], style, {
      pointIdx: new Set(),
      circleIdx: new Set(),
      hiddenVertexIdx: hidden,
      color: ink,
    }),
    pointMoves: { pointCount: points.length, vertices, moved },
  };
};

/**
 * A renderer that keeps what a GPU would hold: a whole upload replaces its copy,
 * an update writes only the runs it is given into it.
 */
function recordingRenderer() {
  const calls: string[] = [];
  const held = { a: new Float32Array(), b: new Float32Array(), center: new Float32Array() };
  const write = (into: Float32Array, from: Float32Array, runs: readonly InstanceRun[]) => {
    for (const { first, count } of runs) {
      into.set(from.subarray(first * 2, (first + count) * 2), first * 2);
    }
  };
  const renderer = {
    setStrokes(next: StrokeGeometry) {
      calls.push('setStrokes');
      held.a = next.a.slice();
      held.b = next.b.slice();
    },
    setPoints(next: PointGeometry) {
      calls.push('setPoints');
      held.center = next.center.slice();
    },
    updateStrokes(next: StrokeGeometry, runs: readonly InstanceRun[]) {
      calls.push('updateStrokes');
      write(held.a, next.a, runs);
      write(held.b, next.b, runs);
    },
    updatePoints(next: PointGeometry, runs: readonly InstanceRun[]) {
      calls.push('updatePoints');
      write(held.center, next.center, runs);
    },
  };
  return { renderer: renderer as unknown as CpRenderer, calls, held };
}

const ids = new Set([1, 4, 8, 15, 22, 36]);
const c = Math.cos(0.7) * 1.2;
const s = Math.sin(0.7) * 1.2;
const MATRICES: CpAffineMatrix[] = [
  translationMatrix({ x: 0.25, y: -1 / 3 }),
  [c, -s, s, c, 2 / 9, 5.5],
  translationMatrix({ x: -7, y: 1e-6 }),
];

describe('createCpMovePreview', () => {
  it('builds the first move whole and patches the rest to exactly what a build uploads', () => {
    const { renderer, calls, held } = recordingRenderer();
    const preview = createCpMovePreview(renderer);
    let builds = 0;
    const counted: CpMovePreviewBuild = (move) => {
      builds++;
      return build(move);
    };
    for (const matrix of MATRICES) preview.show({ ids, matrix }, counted);

    expect(builds).toBe(1);
    expect(calls).toEqual([
      'setStrokes',
      'setPoints',
      'updateStrokes',
      'updatePoints',
      'updateStrokes',
      'updatePoints',
    ]);
    const fresh = build({ ids, matrix: MATRICES[MATRICES.length - 1] });
    expect(held.a).toEqual(fresh.strokes.a);
    expect(held.b).toEqual(fresh.strokes.b);
    expect(held.center).toEqual(fresh.points.center);
  });

  it('moves hinted creases, so their overlays are among what it uploads', () => {
    const scene: CpMovePreviewScene = build({ ids, matrix: MATRICES[0] });
    expect(scene.strokeMoves?.moves.overlays.length).toBeGreaterThan(0);
    expect(scene.pointMoves.moved.length).toBeLessThan(ids.size * 2);
  });

  it('builds whole again when anything but the matrix changes', () => {
    const { renderer, calls } = recordingRenderer();
    const preview = createCpMovePreview(renderer);
    const whole = () => calls.filter((call) => call === 'setStrokes').length;
    const move = (overrides: Partial<CpTransformPreview> = {}): CpTransformPreview => ({
      ids,
      matrix: MATRICES[1],
      ...overrides,
    });

    preview.show(move(), build);
    preview.show(move(), build);
    expect(whole()).toBe(1);
    // Other lines,
    preview.show(move({ ids: new Set([2]) }), build);
    expect(whole()).toBe(2);
    // other ends held,
    preview.show(move({ ids: new Set([2]), heldEndpoints: new Set([3]) }), build);
    expect(whole()).toBe(3);
    // another builder (a new document, selection or look),
    const rebuilt: CpMovePreviewBuild = (next) => build(next);
    preview.show(move({ ids: new Set([2]) }), rebuilt);
    expect(whole()).toBe(4);
    // and a gesture that ended.
    preview.end();
    preview.show(move({ ids: new Set([2]) }), rebuilt);
    expect(whole()).toBe(5);
  });

  it('builds every move whole when the build does not say what it moved', () => {
    const { renderer, calls } = recordingRenderer();
    const preview = createCpMovePreview(renderer);
    const silent: CpMovePreviewBuild = (move) => ({ ...build(move), strokeMoves: null });
    for (const matrix of MATRICES) preview.show({ ids, matrix }, silent);
    expect(calls.filter((call) => call === 'setStrokes')).toHaveLength(MATRICES.length);
  });
});

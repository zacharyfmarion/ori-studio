import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  FOLDED_3D_CELL_ATTR_STRIDE,
  type OristudioCpFolded3dRenderModel,
} from '../../engine/oristudioCpTypes';
import {
  initSync,
  solve_spatial_spread,
} from '../../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm';
import { signedArea2 } from '../../paper3d/folded3dMesh';
import { cellRing, cellStack } from '../../paper3d/folded3dModelReader';
import type { StartFigureLayers, StartFigureView } from './startFigureAsset';
import { spreadMesh, startFigureLayers } from './startFigureLayers';

/** A kernel answer, from the folded figure's own tests unless it is one of ours. */
function fixture(
  name: string,
  folder = 'paper3d/__fixtures__/material'
): OristudioCpFolded3dRenderModel {
  // Vitest's root is `apps/web`.
  const file = `src/${folder}/${name}.rendermodel.json`;
  return JSON.parse(readFileSync(resolve(process.cwd(), file), 'utf8'));
}

/** The same model with a point gone from a cell's outline, one that lies along its side. */
function withoutPoint(
  model: OristudioCpFolded3dRenderModel,
  cell: number,
  point: number
): OristudioCpFolded3dRenderModel {
  const start = model.cell_attr[cell * FOLDED_3D_CELL_ATTR_STRIDE + 1]!;
  return {
    ...model,
    cell_points: model.cell_points.filter((_, i) => Math.floor(i / 3) !== start + point),
    cell_attr: model.cell_attr.map((value, i) => {
      const [of, field] = [
        Math.floor(i / FOLDED_3D_CELL_ATTR_STRIDE),
        i % FOLDED_3D_CELL_ATTR_STRIDE,
      ];
      // Where a cell's points start, and how many it has.
      return (of > cell && field === 1) || (of === cell && field === 2) ? value - 1 : value;
    }),
  };
}

/** Models that fold flat. */
const FLAT: [string, OristudioCpFolded3dRenderModel][] = [
  ['pinwheel', fixture('pinwheel')],
  // Each of its four flaps lies on the next, all the way round.
  ['pinwheel_cyclic', fixture('pinwheel_cyclic')],
  // One flap's corner lies partway along the other's edge, and the paper under them is cut
  // there on one side and not on the other. Made from the `.cp` beside it:
  // cargo run -p oristudio-cp --release --example fold3d_render_model -- --source <it>
  ['two-flaps', withoutPoint(fixture('two-flaps', 'components/start/__fixtures__'), 1, 2)],
];

/** Stood up to face the reader, and turned this far either side. */
const turning = (degrees: number): StartFigureView => ({
  yaw: 0,
  orient: [-Math.PI / 2, 0, 0],
  turn: (degrees * Math.PI) / 180,
});

/** What the generator makes of a model. It checks its own picture against the whole model's. */
const layersOf = (model: OristudioCpFolded3dRenderModel, spread: number, degrees: number) =>
  startFigureLayers(model, spreadMesh(model, spread, solve_spatial_spread), turning(degrees), {
    perspective: true,
  });

/** How much of a flat fold's paper is among the `outer` outermost layers wherever it lies. */
function outermost(model: OristudioCpFolded3dRenderModel, outer: number): number {
  let [kept, all] = [0, 0];
  for (let cell = 0; cell < model.cell_count; cell += 1) {
    const ring = cellRing(model, cell);
    const area = Math.abs(
      ring.reduce((sum, [x, y], i) => {
        const [nextX, nextY] = ring[(i + 1) % ring.length]!;
        return sum + signedArea2(0, 0, x, y, nextX, nextY);
      }, 0)
    );
    const layers = cellStack(model, cell).length;
    kept += area * Math.min(layers, outer);
    all += area * layers;
  }
  return kept / all;
}

const threes = (values: readonly number[]): number[][] =>
  Array.from({ length: values.length / 3 }, (_, i) => values.slice(i * 3, i * 3 + 3));

/** Each layer's triangles, as vertex numbers. */
const trianglesOf = ({ faceIndices, ranges }: StartFigureLayers): number[][][] =>
  ranges.map(({ faceIndexStart, faceIndexCount }) =>
    threes(faceIndices.slice(faceIndexStart, faceIndexStart + faceIndexCount))
  );

beforeAll(() => {
  initSync({
    module: readFileSync(
      resolve(
        process.cwd(),
        'src/generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm_bg.wasm'
      )
    ),
  });
});

describe.each(FLAT)('startFigureLayers of a %s', (_name, model) => {
  it('leaves out the paper no view shows', () => {
    // With its layers closed, one side of it shows from the front and the other from behind.
    expect(layersOf(model, 0, 45).share).toBeCloseTo(outermost(model, 1), 6);
    expect(layersOf(model, 0, 100).share).toBeCloseTo(outermost(model, 2), 6);
    expect(outermost(model, 1)).toBeLessThan(1);
  });

  it('gives every layer something to draw, and says which lies over which', () => {
    const { layers } = layersOf(model, 10, 20);
    expect(layers.ranges).toHaveLength(model.face_count);
    for (const triangles of trianglesOf(layers)) expect(triangles.length).toBeGreaterThan(0);
    expect(layers.orders.length).toBeGreaterThan(0);
    for (const pair of layers.orders) {
      expect(new Set(pair).size).toBe(2);
      for (const layer of pair) expect(layers.ranges[layer]).toBeDefined();
    }
  });

  it('leaves no seam in a layer for what is behind it to show through', () => {
    // Where one piece of a layer has a corner on another's edge and the other has none,
    // rounding pulls the two apart, and specks twinkle along the seam as the figure turns.
    const { layers } = layersOf(model, 10, 20);
    const at = threes(layers.positions);
    for (const triangles of trianglesOf(layers)) {
      const corners = [...new Set(triangles.flat())];
      const edges = triangles.flatMap(([p, q, r]) => [
        [p!, q!],
        [q!, r!],
        [r!, p!],
      ]);
      for (const [a, b] of edges) {
        const along = at[b!]!.map((value, axis) => value - at[a!]![axis]!);
        const length = Math.hypot(...along);
        for (const corner of corners) {
          if (corner === a || corner === b) continue;
          const from = at[corner]!.map((value, axis) => value - at[a!]![axis]!);
          const part = from.reduce((sum, value, axis) => sum + value * along[axis]!, 0) / length;
          const off = Math.hypot(...from.map((v, axis) => v - (part * along[axis]!) / length));
          expect(off > 0.01 || part < 0.01 || part > length - 0.01).toBe(true);
        }
      }
    }
  });
});

describe('startFigureLayers', () => {
  it('refuses a model that does not fold flat', () => {
    expect(() => layersOf(fixture('hinge_90'), 10, 20)).toThrow('folds flat');
  });

  it('refuses to leave out paper that shows', () => {
    // A kernel answer with a cell gone from it: the picture would have a hole there.
    const model = fixture('pinwheel');
    const spread = spreadMesh(model, 10, solve_spatial_spread);
    const holed = { ...model, cell_count: model.cell_count - 1 };
    expect(() => startFigureLayers(holed, spread, turning(20))).toThrow('looks different');
  });
});

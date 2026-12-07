import { describe, expect, it } from 'vitest';
import { spreadAmountSlider } from '../../../cp-workspace/folded/layerSpreadControls';
import { DEFAULT_CONNECTED_SPREAD } from '../../../cp-workspace/folded/layerSpreadSettings';
import { spatialSpreadPercent } from '../../../cp-workspace/folded/spatialSpreadSettings';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { MAX_SPATIAL_SPREAD_AMOUNT } from '../../../paper3d/spatialSpreadAmount';
import { DEFAULT_FOLD_CONNECTED_SPREAD } from '../../document/foldSpreadDefaults';
import type { FoldActionGeometry, FoldAnalysis } from '../../engine/foldEngineWire';
import { restingSpread } from '../useFoldCanvasPaint';
import { foldPlacedSpreadAmount, foldPosedMesh } from './foldPlacedSpread';

/**
 * A step's spread read on a 3D state (D17): the same percentage of the
 * spatial control as of its own kind's, and the mesh posed as the core's
 * uniform poses it.
 */
describe('foldPlacedSpreadAmount', () => {
  it('is 0 with no spread, the rest pose', () => {
    expect(foldPlacedSpreadAmount(null)).toBe(0);
    expect(foldPlacedSpreadAmount({ ...DEFAULT_CONNECTED_SPREAD, amount: 0 })).toBe(0);
  });

  it('reads a step’s spread at the percentage its own Amount shows', () => {
    for (const spread of [
      DEFAULT_FOLD_CONNECTED_SPREAD,
      { ...DEFAULT_CONNECTED_SPREAD, amount: 1 },
      { ...DEFAULT_CONNECTED_SPREAD, amount: 2 },
      { kind: 'depth' as const, amount: 0.025, toward: 'down' as const },
      { kind: 'affine' as const, amount: 0.12, keep: 'top' as const, skew: 1, axisDeg: 81 },
    ]) {
      const shown = spread.amount * spreadAmountSlider(spread.kind, spread.amount).scale;
      expect(spatialSpreadPercent(foldPlacedSpreadAmount(spread))).toBeCloseTo(shown, 9);
    }
    // Fold's default, 7% on its control, is 7% of the spatial control's.
    expect(foldPlacedSpreadAmount(DEFAULT_FOLD_CONNECTED_SPREAD)).toBeCloseTo(
      0.07 * MAX_SPATIAL_SPREAD_AMOUNT,
      12
    );
    // The whole control is the whole spatial control.
    expect(foldPlacedSpreadAmount({ ...DEFAULT_CONNECTED_SPREAD, amount: 2 })).toBe(
      MAX_SPATIAL_SPREAD_AMOUNT
    );
  });

  it('rests while a fold is being located: a pick in hand, or a fold located, draws the 3D state unspread', () => {
    // The canvas hands the 3D pane the resting spread (`FoldCanvas`), as the flat pane: so the located
    // line and the moving tint, drawn through the plane at rest, lie on the paper as it is drawn.
    const spread = DEFAULT_FOLD_CONNECTED_SPREAD;
    const nothing = { action: null, analysis: null };
    expect(foldPlacedSpreadAmount(restingSpread(spread, nothing))).toBeGreaterThan(0);
    expect(foldPlacedSpreadAmount(restingSpread(spread, nothing, true))).toBe(0);
    const located = { action: {} as FoldActionGeometry, analysis: null };
    expect(foldPlacedSpreadAmount(restingSpread(spread, located))).toBe(0);
    const analysed = { action: null, analysis: {} as FoldAnalysis };
    expect(foldPlacedSpreadAmount(restingSpread(spread, analysed))).toBe(0);
  });
});

describe('foldPosedMesh', () => {
  const mesh = {
    positions: Float32Array.from([0, 1, 2, 3, 4, 5]),
    displacement: Float32Array.from([1, 0, -1, 0.5, 0.5, 0.5]),
  } as unknown as Folded3dMesh;

  it('moves each vertex by the displacement field times the amount, as the shader’s uniform does', () => {
    expect([...foldPosedMesh(mesh, 2).positions]).toEqual([2, 1, 0, 4, 5, 6]);
  });

  it('is the mesh itself at 0, or with no field to move by', () => {
    expect(foldPosedMesh(mesh, 0)).toBe(mesh);
    const rest = { positions: mesh.positions } as unknown as Folded3dMesh;
    expect(foldPosedMesh(rest, 1.5)).toBe(rest);
  });
});

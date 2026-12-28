import { describe, expect, it } from 'vitest';
import strip from '../../../../../tests/fixtures/fold-angle-3d/spread-strip.render.json';
import box from '../../paper3d/__fixtures__/material/box_90.rendermodel.json';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import type { SpatialSpreadSolution } from '../../paper3d/folded3dMaterial';
import type { FoldedFigureSpread } from './foldedFigureSpread';
import { posedSpatialMesh, spatialBaseMesh, spatialSource } from './folded3dSpread';

/**
 * The Diagram's capture of a spread figure poses the spread mesh by the 3D
 * paper core's posed mesh (`posedMesh`), the one Fold and Pose draw by
 * (`implementation-plans/pose-floor-rotation.md`, L21): to the byte what it
 * drew by its own formula before, and still nothing where nothing is spread.
 */

/** A solved spread with a displacement for every point of the figure, none of them round. */
function solved(model: OristudioCpFolded3dRenderModel): SpatialSpreadSolution {
  return {
    version: 'spatial-vector-v1',
    status: 'Solved',
    constraint_residual: 0,
    mean_gap: 0.1,
    max_order_violation: 0,
    displacements: spatialSource(model).source.positions.map((_, i) => [
      0.0137 * (i % 7) - 0.041,
      0.0213 * (i % 3) - 0.0197,
      0.0171 * (i % 5) + 0.003,
    ]),
  };
}

const figureAt = (amount: number, displayStyle = 'Paper5') => ({
  spread: { kind: 'spatial', version: 1, amount } satisfies FoldedFigureSpread,
  displayStyle,
});

describe('posedSpatialMesh', () => {
  it('is the spread mesh posed at the figure’s amount, to the byte, as its own formula posed it', () => {
    for (const fixture of [strip, box]) {
      const model = structuredClone(fixture) as unknown as OristudioCpFolded3dRenderModel;
      // The figure's solve, as the capture finds it once the spread has been drawn.
      const base = spatialBaseMesh(model, null, solved(model));
      const field = base.displacement!;
      expect(field.some((value) => value !== 0)).toBe(true);
      for (const amount of [0.37, 1, 1.9, -0.25]) {
        const posed = posedSpatialMesh(figureAt(amount), model, null)!;
        // What posedSpatialMesh returned before it called posedMesh (folded3dSpread.ts:70-73 at 7bed8fd2c).
        const before = Float32Array.from(base.positions, (v, i) => v + amount * field[i]!);
        expect(new Uint8Array(posed.positions.buffer)).toEqual(new Uint8Array(before.buffer));
        expect(posed.positions).not.toBe(base.positions);
        // Everything else is the spread mesh's own.
        expect({ ...posed, positions: base.positions }).toEqual(base);
        expect(posed.displacement).toBe(field);
      }
    }
  });

  it('is null where the figure draws no spatial spread: none, none at 0, or not the Paper look', () => {
    const model = structuredClone(strip) as unknown as OristudioCpFolded3dRenderModel;
    spatialBaseMesh(model, null, solved(model));
    expect(posedSpatialMesh({ spread: null, displayStyle: 'Paper5' }, model, null)).toBeNull();
    expect(posedSpatialMesh(figureAt(0), model, null)).toBeNull();
    expect(posedSpatialMesh(figureAt(-0), model, null)).toBeNull();
    expect(posedSpatialMesh(figureAt(1, 'Transparent3'), model, null)).toBeNull();
  });
});

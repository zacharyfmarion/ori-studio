/**
 * Layer spread on a 3D state (`implementation-plans/fold-3d-folds.md`, "The
 * pane turns 3D", Spread, D17): the 3D paper core's spatial spread, a
 * uniform on the same mesh, as Pose uses it (`DiagramPose3dView.tsx`).
 *
 * A Fold step holds one spread setting whatever its state (`foldStepSpread`),
 * the flat kind Diagram and Edit's flat figures share, and its Amount reads as
 * a share of its kind's 0–100% control (`spreadAmountSlider`). A 3D state
 * spreads its layers by the spatial field instead, whose Amount Edit reads on
 * the same 0–100% control (`spatialSpreadPercent`). So the step's spread is
 * read at the same percentage: "7%" spreads a 3D state 7% of the way the
 * spatial control goes, as it spreads a flat one 7% of the way its own does.
 * Off, or no spread, is 0: the rest pose.
 *
 * Pure: no React, no worker.
 */
import type { LayerSpreadOptions } from '../../../cp-workspace/folded/foldedLayerSpread';
import { spreadAmountSlider } from '../../../cp-workspace/folded/layerSpreadControls';
import { spatialSpreadFromPercent } from '../../../cp-workspace/folded/spatialSpreadSettings';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { clampSpatialSpreadAmount } from '../../../paper3d/spatialSpreadAmount';

/** The spatial spread amount a step's spread setting draws a 3D state at: 0 for none. */
export function foldPlacedSpreadAmount(spread: LayerSpreadOptions | null): number {
  if (!spread || !(spread.amount > 0)) return 0;
  const percent = spread.amount * spreadAmountSlider(spread.kind, spread.amount).scale;
  return clampSpatialSpreadAmount(spatialSpreadFromPercent(percent));
}

/**
 * The mesh as the GPU draws it at `amount`: its positions moved by the
 * displacement field, `positions + amount · displacement`, as the core's
 * shader does with its `displacementScale` uniform and as the Diagram's
 * capture poses it (`posedSpatialMesh`). The mesh itself at 0, or when it
 * carries no field (the rest mesh, the skins mesh).
 */
export function foldPosedMesh(mesh: Folded3dMesh, amount: number): Folded3dMesh {
  const field = mesh.displacement;
  if (!field || amount === 0) return mesh;
  return {
    ...mesh,
    positions: Float32Array.from(mesh.positions, (v, i) => v + amount * field[i]!),
  };
}

/**
 * The layers of a step's finished flat fold, for Pose's simulator to draw it in
 * the order of (`implementation-plans/simulated-folded-order.md`): what the pose
 * controller answers, read off the kernel's own scene of that fold.
 */
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import { foldOfScene } from './poseCarry';

/** Why a step has no layer order to be drawn in. */
export type NoFoldedOrder =
  /** Its creases fold in 3D, so no flat fold finishes them. */
  | 'spatial'
  /** They fold flat, but the kernel finds no layer order. */
  | 'none'
  /** The fold was stopped or failed, or the step's own layer order cannot be shown on it. */
  | 'unread';

export type StepFoldedOrder =
  { kind: 'order'; order: SheetFoldedOrder } | { kind: 'no-order'; why: NoFoldedOrder };

/**
 * What `scene`'s fold stacks, each face by its outline on the paper; null for a
 * fold that names nothing on its paper.
 */
export function foldedOrderOfScene(
  scene: Pick<OristudioCpFoldedPaperScene, 'flipped' | 'faces' | 'subfaces' | 'sheet_points'>
): SheetFoldedOrder | null {
  const paper = foldOfScene(scene);
  if (!paper) return null;
  return {
    faces: paper.faces.map(({ ring }, index) => ({
      ring,
      // Up is toward the viewer of the front pass, as the pairs are, whichever pass this is.
      frontUp: scene.faces[index]!.front_up !== scene.flipped,
    })),
    width: paper.width,
    height: paper.height,
    pairs: layerOrderSceneRelations(scene),
  };
}

/**
 * The layers of a step's finished flat fold, for a simulation of it to be drawn in
 * the order of (`implementation-plans/simulated-folded-order.md`): which fold that is,
 * and what it stacks, read off the kernel's own scene of it. Pose's live simulator
 * asks its controller, and a step given another's view asks its capture.
 */
import { resolveFoldRoute, type FoldRoute } from '../../cp-workspace/folded/foldRoute';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import { sameLayerOrderAttention } from '../../layer-order/host/layerOrderResolution';
import type { LayerOrderAttention } from '../../lib/layerOrder/layerOrderRecord';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import { renderToShowAs, type DiagramCpSource } from '../document/diagramDocument';
import { flaggedLayerOrder, type StepLayerOrder } from './captureLayerOrder';
import type { CaptureSession, HeldLayerOrder } from './captureSession';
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
  /** `attention`: what of the step's own layer order needs a look, where it was read from one and something does. */
  | { kind: 'order'; order: SheetFoldedOrder; attention?: LayerOrderAttention }
  | { kind: 'no-order'; why: NoFoldedOrder };

/**
 * Which of the kernel's layer orders finishes a step that keeps none of its own: its
 * flat pose's, shown now or remembered, else the first.
 */
export function finishedFoldCase(source: Pick<DiagramCpSource, 'render' | 'remembered'>): number {
  const folded = renderToShowAs(source, 'folded');
  return folded.mode === 'folded-flat' ? folded.foldCase : 1;
}

/** That creases which do not fold flat have no order: they fold in 3D, or not at all. */
export function withoutFlatFold({ kind }: Exclude<FoldRoute, { kind: 'flat' }>): StepFoldedOrder {
  return { kind: 'no-order', why: kind === 'spatial' ? 'spatial' : 'none' };
}

/** What a flat fold stacks, read off its paper; none for a fold that reached no paper or names nothing on it. */
export function stepFoldedOrderOf(
  scene: OristudioCpFoldedPaperScene | null,
  attention?: LayerOrderAttention | null
): StepFoldedOrder {
  const order = scene && foldedOrderOfScene(scene);
  if (!order) return { kind: 'no-order', why: 'none' };
  return { kind: 'order', order, ...(attention ? { attention } : {}) };
}

/**
 * The layer order a step keeps with a picture drawn in it, as `read` read it: its own,
 * needing a look at what that found and no more. One flagged when it could not be drawn
 * is not once it is.
 */
export function layerOrderDrawnIn(
  own: StepLayerOrder | null,
  read: StepFoldedOrder | null
): StepLayerOrder | null {
  if (!own || read?.kind !== 'order') return own;
  const attention = read.attention ?? null;
  return sameLayerOrderAttention(own.record.attention ?? null, attention)
    ? own
    : flaggedLayerOrder(own, attention);
}

/** A step's creases, and what Pose folds them flat by. */
export interface FinishedFold {
  document: OristudioCpDocumentSnapshot;
  lineIds: readonly number[];
  /** The face it holds still, from 1. */
  startingFace: number;
  /** The kernel's order it is in ({@link finishedFoldCase}), where it has none of its own. */
  foldCase: number;
  layerOrder: HeldLayerOrder | null;
}

/** What a step's creases stack, folded flat by its pose session, which lets go of the fold once read. */
export async function readFinishedFold(
  session: Pick<CaptureSession, 'flat' | 'flatPaperScene' | 'dispose'>,
  { document, lineIds, startingFace, foldCase, layerOrder }: FinishedFold
): Promise<StepFoldedOrder> {
  const route = resolveFoldRoute(document, lineIds);
  if (route.kind !== 'flat') return withoutFlatFold(route);
  try {
    const { noLayerOrder, layerOrder: shown } = await session.flat(
      document,
      lineIds,
      startingFace,
      'front',
      foldCase,
      undefined,
      layerOrder
    );
    return stepFoldedOrderOf(
      noLayerOrder ? null : await session.flatPaperScene(),
      shown?.attention
    );
  } finally {
    session.dispose();
  }
}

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

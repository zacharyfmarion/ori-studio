/**
 * Edit layer order… in a Collapse's window and its Choose layer order
 * (`implementation-plans/fold-order-constraints.md`,
 * `implementation-plans/fold-keep-still-layers.md`): when a Collapse lands in
 * more orders than anyone would page through, or in another than the one it
 * keeps, the Layer order dialog chooses among them by constraints. This is
 * its ask of the dialog, and what of the answer the step takes.
 *
 * - **What the dialog analyses** is the engine's opening of the order on
 *   screen (`collapseLayerOpening`), as Adjust order's of a state
 *   (`foldAdjustOrderRequest`): the paper collapsed with that order, no
 *   Rotate (the Collapse keeps its pose), no record. Nothing is held: a
 *   Collapse chooses its whole order, so the dialog offers every order the
 *   ‹ n of m › lists, those its search never reached, and those left out as
 *   they move layers that could stay.
 * - **What Apply hands back** is the relations chosen, for the engine's pick
 *   to turn into the Collapse's op (`chosen`); an Apply that changed nothing
 *   is the order on screen (`shown`), which Collapse, or Use this order,
 *   would commit. Anything else commits nothing and leaves the window as it
 *   was.
 *
 * Pure: no React, no store, no engine.
 */
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import type { FoldAdjustOrderOpening } from '../engine/foldEngineIoWire';
import type { FoldImportView } from '../io/foldImportLayerOrder';
import { foldAdjustOrderRequest } from '../order/adjustOrderRequest';

/** What the dialog opens on for the order on screen (see the module docs). */
export function collapseLayerOrderRequest(
  opening: FoldAdjustOrderOpening,
  view: FoldImportView
): LayerOrderRequest {
  return { ...foldAdjustOrderRequest(opening, view), surface: 'fold_collapse' };
}

/** What of the dialog's answer the step takes (see the module docs). */
export type CollapseLayerOrderAnswer =
  | { readonly kind: 'chosen'; readonly digest: string; readonly relations: Uint32Array }
  | { readonly kind: 'shown' }
  | { readonly kind: 'none' };

export function collapseLayerOrderAnswer(
  outcome: LayerOrderDialogOutcome
): CollapseLayerOrderAnswer {
  switch (outcome.kind) {
    case 'applied':
      return {
        kind: 'chosen',
        digest: outcome.applied.source.digest,
        relations: outcome.applied.relations,
      };
    case 'unchanged':
      return { kind: 'shown' };
    default:
      return { kind: 'none' };
  }
}

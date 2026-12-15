/**
 * Add constraints… in Fold's Choose layer order
 * (`implementation-plans/fold-order-constraints.md`): when a fold has more
 * orders than anyone would page through, the Layer order dialog chooses
 * among them. This is its ask of the dialog, and what of the answer the
 * step takes.
 *
 * - **What the dialog analyses** is the engine's opening of the state the
 *   order previewed lands (`FoldOrderOpening`), Adjust order's
 *   (`foldAdjustOrderRequest`): the paper and the order on screen, no
 *   Rotate (the step keeps the fold's pose), no record.
 * - **What it holds** (`fixed`) is every pair the fold has decided: the
 *   dialog offers only the pairs the previewed step's completion leaves to
 *   choose, so its orders are the fold's own, within the landing previewed,
 *   never every flat stacking of the paper (a fold offers only orders its
 *   motion reaches).
 * - **What Apply hands back** is the relations chosen, for the engine's pick
 *   to turn into the step's completion (`chosen`); an Apply that changed
 *   nothing is the order previewed (`shown`), which Use this order would
 *   commit. Anything else commits nothing and leaves the chooser as it was.
 *
 * Pure: no React, no store, no engine.
 */
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import type { FoldCompletionChoice, FoldOp } from '../document/foldSequenceDocument';
import type { FoldOrderOpening } from '../engine/foldEngineIoWire';
import type { FoldImportView } from '../io/foldImportLayerOrder';
import { foldAdjustOrderRequest } from '../order/adjustOrderRequest';

/** What the dialog opens on for the order previewed (see the module docs). */
export function foldOrderRequest(
  opening: FoldOrderOpening,
  view: FoldImportView
): LayerOrderRequest {
  return {
    ...foldAdjustOrderRequest(opening, view),
    surface: 'fold_order',
    fixed: Uint32Array.from(opening.fixed),
  };
}

/** What of the dialog's answer the step takes (see the module docs). */
export type FoldOrderAnswer =
  | { readonly kind: 'chosen'; readonly digest: string; readonly relations: Uint32Array }
  | { readonly kind: 'shown' }
  | { readonly kind: 'none' };

export function foldOrderAnswer(outcome: LayerOrderDialogOutcome): FoldOrderAnswer {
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

/**
 * Whether the chooser offers Add constraints… for the order previewed:
 *
 * - `null`, no button: the fold lands in 3D, which the dialog cannot fold,
 *   or it is a Collapse, whose order is its own op's;
 * - `landing`: the order previewed is still landing;
 * - `no_choice`: its completion names no pair, so the dialog would have
 *   nothing to choose: the fold's other orders land it elsewhere, which the
 *   arrows step through;
 * - `ready`: the dialog can open on it.
 */
export type FoldOrderConstrainOffer = 'landing' | 'no_choice' | 'ready';

export function foldOrderConstrainOffer({
  op,
  completion,
  placed,
  landed,
}: {
  /** The op previewed, once there is one. */
  readonly op: FoldOp | null;
  /** Its step's completion, if it has one. */
  readonly completion: FoldCompletionChoice | undefined;
  /** It lands in 3D. */
  readonly placed: boolean;
  /** Its landed state is held for it. */
  readonly landed: boolean;
}): FoldOrderConstrainOffer | null {
  if (placed || op?.kind === 'collapse') return null;
  if (!op || !landed) return 'landing';
  return completion && completion.orders.length > 0 ? 'ready' : 'no_choice';
}

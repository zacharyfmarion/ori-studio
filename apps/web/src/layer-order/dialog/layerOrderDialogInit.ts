/**
 * What a host's request decides about the dialog, read in one place: the
 * inspector's reducer init (`LayerOrderDialogInit`, spread in by
 * `useLayerOrderDialog`), whose model alone decides what Apply writes (D16).
 * Read anywhere else, a decider could drift from it: an untouched Apply on a
 * stale figure's record (D12) or a flagged one (D10) must write, and an
 * opening from Review… (D14) must open on the flagged rows.
 *
 * Pure: a request in, plain values out.
 */
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import type { LayerFace } from '../engine/faceIndex';
import { untouchedApplyWrites } from '../model/layerOrderDecisions';
import type { LayerOrderDialogInit } from '../model/layerOrderState';

/** The init fields a request decides; the host's surface and the hook's clock are the caller's. */
export type LayerOrderRequestInit = Pick<
  LayerOrderDialogInit,
  'hasRecord' | 'recordNeedsAttention' | 'review' | 'xray' | 'hold'
>;

/**
 * The face the request's fold holds still, when the host offers the Hold
 * still pin (`LayerOrderRequest.held`): its `startingFaceId` less one. Null
 * with no pin: the host asked for none, offers no Rotate (a held face always
 * hands a turn back), or names no face (from 1) for its fold to hold. The one
 * place the dialog asks whether there is a pin.
 */
export function layerOrderHeldFace(request: LayerOrderRequest): LayerFace | null {
  if (!request.held || request.rotate === false) return null;
  const { startingFaceId } = request.source;
  return Number.isInteger(startingFaceId) && startingFaceId >= 1 ? startingFaceId - 1 : null;
}

/**
 * The reducer's init, as far as the request decides it:
 *
 * - `hasRecord`: the session restores a saved record, else opens on the host's order;
 * - `recordNeedsAttention`: even an untouched Apply writes
 *   (`untouchedApplyWrites`): the record was flagged after an edit, or the
 *   host's picture is of creases that changed since (`applyRefolds`);
 * - `review`: opened from the host's Review…, so on the flagged rows;
 * - `xray`: the host's look;
 * - `hold`: the Hold still pin (`layerOrderHeldFace`), holding the host's
 *   face by its spot, with the host's rest turn and side for a fold it holds
 *   anew (the front when it names none), and whether it opens pressed.
 */
export function layerOrderRequestInit(request: LayerOrderRequest): LayerOrderRequestInit {
  const face = layerOrderHeldFace(request);
  const { held } = request;
  return {
    hasRecord: request.record !== null,
    recordNeedsAttention: untouchedApplyWrites(request.record, request.applyRefolds),
    review: request.review === true,
    xray: request.look.xray,
    hold:
      face !== null && held
        ? {
            face,
            spot: held.spot,
            restTurnDeg: held.restTurnDeg,
            restSide: held.restSide ?? 'front',
            armed: held.armed === true,
          }
        : null,
  };
}

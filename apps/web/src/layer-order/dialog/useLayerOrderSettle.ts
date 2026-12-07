/**
 * The Layer order dialog's two ways out, bound to its session and its host's
 * waiting promise (`implementation-plans/layer-order-dialog.md`, rows U4 and
 * U10): Cancel (and the close button and Escape) and Apply.
 *
 * - **Cancel** answers `cancelled`. The dialog goes as the opening settles,
 *   and its worker with it (`useLayerOrderSession`), mid-call or not: the
 *   Opening frame's Cancel included.
 * - **Apply** carries out what the inspector's model decided (its `apply`
 *   effect, `LayerOrderApplyResult`), and decides nothing itself: D16 is the
 *   model's alone, against the baseline it keeps across every open and
 *   restore, Keep trying's included. Nothing changed answers `unchanged` with
 *   no save, and the host writes nothing. Otherwise it saves through the
 *   engine, writing back the carried rows the model still lists, and answers
 *   `applied` with the record and relations for the host to fold
 *   (`applyLayerOrderSession`). The save changes nothing in the session, so a
 *   save the engine refuses (a record over its budget) keeps the dialog open
 *   with the reason, as it was.
 * - **A held face** the Hold still pin moved always writes (the model's
 *   `changed`, build decision 8): its `applied` answer carries `held`, the new
 *   face from 1 and the order on screen the save read, for the host to fold
 *   again from that face.
 * - **The side** the folded pane shows, when it is not the host's, rides on
 *   `applied` and `unchanged` alike, as the turn does
 *   (`implementation-plans/fold-import-dialog-side.md`).
 */
import { useCallback, useState } from 'react';
import type { LayerOrderHeldAnswer } from '../../lib/layerOrder/layerOrderRequest';
import type { LayerRefusal } from '../engine/layerOrderEngine';
import type { LayerSide } from '../engine/layerOrderWire';
import type { LayerHeldMove, LayerOrderApplyResult } from '../model/layerOrderState';
import { settleLayerOrderDialog, type LayerOrderDialogOpening } from './layerOrderDialogStore';
import type { LayerOrderSession } from './useLayerOrderSession';

/**
 * A hold the pin moved, as the host hears it: the face as the kernel numbers
 * it (from 1) and the order on screen, `relations`, read as Apply saved.
 */
export function layerOrderHeldAnswer(
  moved: LayerHeldMove,
  relations: Uint32Array
): LayerOrderHeldAnswer {
  return {
    spot: { x: moved.spot.x, y: moved.spot.y },
    startingFaceId: moved.face + 1,
    sideChanged: moved.sideChanged,
    relations,
  };
}

/**
 * How an Apply went: the dialog is answered with a record (`applied`) or with
 * nothing to write (`unchanged`), the save refused it and the dialog stays
 * open with the reason (`refused`), or it did nothing (`skipped`: already
 * applying, no session, or the engine went away).
 */
export type LayerOrderApplyOutcome = 'applied' | 'unchanged' | 'refused' | 'skipped';

export interface LayerOrderSettle {
  readonly cancel: () => void;
  /** Apply what the model decided Apply writes, and the turn and side it hands back, if any. Resolves how it went. */
  readonly apply: (
    result: LayerOrderApplyResult,
    turnDeg?: number | null,
    side?: LayerSide | null
  ) => Promise<LayerOrderApplyOutcome>;
  /** An Apply is saving: Apply waits, Cancel still closes. */
  readonly applying: boolean;
  /** Why the last Apply could not save, until the next. */
  readonly applyRefusal: LayerRefusal | null;
}

export function useLayerOrderSettle(
  opening: LayerOrderDialogOpening,
  session: LayerOrderSession
): LayerOrderSettle {
  const [applying, setApplying] = useState(false);
  const [applyRefusal, setApplyRefusal] = useState<LayerRefusal | null>(null);
  const { id } = opening;
  const { status, apply: save } = session;

  const cancel = useCallback(() => {
    settleLayerOrderDialog(id, { kind: 'cancelled' });
  }, [id]);

  const apply = useCallback(
    async (
      result: LayerOrderApplyResult,
      turnDeg: number | null = null,
      side: LayerSide | null = null
    ): Promise<LayerOrderApplyOutcome> => {
      if (applying || status.kind !== 'ready') return 'skipped';
      const turn = turnDeg === null ? {} : { turnDeg };
      const seen = side === null ? {} : { side };
      if (result.kind === 'no_change') {
        settleLayerOrderDialog(id, { kind: 'unchanged', ...turn, ...seen });
        return 'unchanged';
      }
      setApplying(true);
      setApplyRefusal(null);
      const answer = await save(result.keepCarried);
      setApplying(false);
      // No session, or it went away while saving: the session's status says which.
      if (!answer) return 'skipped';
      if (answer.kind === 'refused') {
        setApplyRefusal(answer.refusal);
        return 'refused';
      }
      const { held } = result;
      settleLayerOrderDialog(
        id,
        held
          ? {
              kind: 'applied',
              applied: answer.applied,
              turnDeg: held.turnDeg,
              ...seen,
              held: layerOrderHeldAnswer(held, answer.applied.relations),
            }
          : { kind: 'applied', applied: answer.applied, ...turn, ...seen }
      );
      return 'applied';
    },
    [applying, id, save, status]
  );

  return { cancel, apply, applying, applyRefusal };
}

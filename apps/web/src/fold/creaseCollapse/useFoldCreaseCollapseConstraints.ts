import { useCallback, useEffect, useRef, useState } from 'react';
import {
  openLayerOrderDialog,
  prefetchLayerOrderDialog,
} from '../../layer-order/dialog/layerOrderDialogGateway';
import { reportError } from '../../monitoring';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import type { FoldCollapseOp } from '../document/foldSequenceDocument';
import { foldImportView } from '../io/foldImportLayerOrder';
import { foldStepInputKey } from '../session/foldSessionEngine';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { collapseLayerOrderAnswer, collapseLayerOrderRequest } from './creaseCollapseLayerOrder';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

/**
 * Where a press of Edit layer order… failed for the order on screen: the
 * dialog could not open on it (`open`), or the order its Apply chose could
 * not be added as the step (`apply`).
 */
export type FoldCollapseConstrainFailure = 'open' | 'apply';

/** Edit layer order… in Collapse's window, and while its orders are reviewed: what its button shows, and its verbs. */
export interface FoldCollapseConstraints {
  /** The order on screen has landed, so the dialog can open on it; until then the button waits, disabled. */
  ready: boolean;
  /** The dialog is open on it, or is being opened, or its Apply is being taken. */
  busy: boolean;
  /** How the last press failed for the order on screen; null when it did not, or was for another. */
  failed: FoldCollapseConstrainFailure | null;
  /** Open the dialog on the order on screen; whether it could. Its Apply commits the order chosen. */
  open: () => boolean;
  /** Load the dialog's code ahead of a press. */
  prefetch: () => void;
}

/**
 * Edit layer order… (`implementation-plans/fold-order-constraints.md`,
 * `implementation-plans/fold-keep-still-layers.md`): from Collapse's window,
 * or while its orders are reviewed, open the Layer order dialog on the order
 * on screen (`creaseCollapseLayerOrder.ts`), and commit the order its Apply
 * chose as Collapse, or Use this order, commits the order on screen
 * (`accept`, given the Collapse's op for that order and the key of the step
 * on screen when the dialog opened). The engine opens on the held Collapse
 * (`collapseLayerOpening`) and turns Apply's relations into its op
 * (`collapsePickLayerOrder`); nothing is folded until the commit. Cancel
 * leaves the window as it was; another order on screen, going into or out of
 * the review, or putting the tool down withdraws the dialog.
 *
 * Null while the Collapse on screen has no other order to choose
 * (`FoldCreaseCollapseTool.orderShown`).
 */
export function useFoldCreaseCollapseConstraints(
  session: FoldSessionSurface,
  collapse: FoldCreaseCollapseTool | null,
  accept: ((op: FoldCollapseOp, stepKey: string) => boolean) | undefined
): FoldCollapseConstraints | null {
  const shown = collapse?.orderShown ?? null;
  const step = shown ? (collapse?.step ?? null) : null;
  const reviewing = collapse?.resolution?.active === true;
  const { pending, withState, readOnly, cursor } = session;
  const handle = cursor.state;
  // The order on screen has landed: Collapse, or the review's Use this order, could commit it now.
  const landed =
    step !== null && pending.status === 'landed' && foldStepInputKey(pending.request) === step.key;

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{
    key: string;
    at: FoldCollapseConstrainFailure;
  } | null>(null);
  const asking = useRef<AbortController | null>(null);
  // Neither the dialog nor a press that failed outlives the order it was for, or the review or window it was in.
  const at = step?.key ?? null;
  useEffect(
    () => () => {
      asking.current?.abort();
      setFailed(null);
    },
    [at, reviewing]
  );

  const open = useCallback((): boolean => {
    if (!shown || !step || step.op.kind !== 'collapse' || !landed || !handle || !accept)
      return false;
    if (busy || readOnly || asking.current) return false;
    const { key } = step;
    const onScreen = step.op;
    const { import: held, choice } = shown;
    const asked = new AbortController();
    asking.current = asked;
    setBusy(true);
    setFailed(null);
    void (async () => {
      try {
        const opened = await withState(handle, (engine) =>
          engine.collapseLayerOpening(held, choice)
        );
        if (asked.signal.aborted) return;
        if (opened.status !== 'answered' || opened.value.status !== 'ok') {
          setFailed({ key, at: 'open' });
          return;
        }
        const request = collapseLayerOrderRequest(
          opened.value,
          foldImportView(useWorkspaceStore.getState())
        );
        const answer = collapseLayerOrderAnswer(
          await openLayerOrderDialog(request, { signal: asked.signal })
        );
        if (asked.signal.aborted || answer.kind === 'none') return;
        // An Apply that changed nothing is the order on screen.
        let chosen = onScreen;
        if (answer.kind === 'chosen') {
          const picked = await withState(handle, (engine) =>
            engine.collapsePickLayerOrder(held, choice, answer.digest, answer.relations)
          );
          if (asked.signal.aborted) return;
          if (picked.status !== 'answered' || picked.value.status !== 'ok') {
            setFailed({ key, at: 'apply' });
            return;
          }
          chosen = picked.value.op;
        }
        if (!accept(chosen, key)) setFailed({ key, at: 'apply' });
      } catch (error) {
        reportError(error, { surface: 'fold:collapse-order-constraints' });
        if (!asked.signal.aborted) setFailed({ key, at: 'open' });
      } finally {
        if (asking.current === asked) asking.current = null;
        setBusy(false);
      }
    })();
    return true;
  }, [shown, step, landed, handle, accept, busy, readOnly, withState]);

  if (!shown) return null;
  return {
    ready: landed,
    busy,
    failed: failed && failed.key === step?.key ? failed.at : null,
    open,
    prefetch: prefetchLayerOrderDialog,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  openLayerOrderDialog,
  prefetchLayerOrderDialog,
} from '../../layer-order/dialog/layerOrderDialogGateway';
import { reportError } from '../../monitoring';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import type { FoldToolStep } from '../canvas/useFoldToolPreview';
import type { FoldCompletionChoice } from '../document/foldSequenceDocument';
import { foldImportView } from '../io/foldImportLayerOrder';
import { foldStepInputKey } from '../session/foldSessionEngine';
import type { FoldSessionSurface } from '../session/useFoldSession';
import {
  foldOrderAnswer,
  foldOrderConstrainOffer,
  foldOrderRequest,
  type FoldOrderConstrainOffer,
} from './foldOrderConstraints';
import type { FoldOrderResolution } from './useFoldOrderResolution';

/**
 * Where a press of Add constraints… failed for the order previewed: the dialog
 * could not open on it (`open`), or the order its Apply chose could not be
 * added as the step (`apply`).
 */
export type FoldOrderConstrainFailure = 'open' | 'apply';

/** Add constraints… while a fold's orders are reviewed: what its button shows, and its verbs. */
export interface FoldOrderConstraints {
  /** Whether the dialog can open on the order previewed (`foldOrderConstrainOffer`). */
  offer: FoldOrderConstrainOffer;
  /** The dialog is open on it, or is being opened, or its Apply is being taken. */
  busy: boolean;
  /** How the last press failed for the order previewed; null when it did not, or was for another. */
  failed: FoldOrderConstrainFailure | null;
  /** Open the dialog on the order previewed; whether it could. Its Apply commits the order chosen. */
  open: () => boolean;
  /** Load the dialog's code ahead of a press. */
  prefetch: () => void;
}

/**
 * Add constraints… (`implementation-plans/fold-order-constraints.md`): while
 * a fold's orders are reviewed, open the Layer order dialog on the order
 * previewed, offering only the pairs its step leaves to choose
 * (`foldOrderConstraints.ts`), and commit the order its Apply chose as Use
 * this order commits one (`accept`, given the step's completion and the key
 * of the step previewed when it opened). The engine opens on the state the
 * preview landed and holds (`foldOrderOpening`), and turns Apply's relations
 * into the step's completion (`foldOrderPick`); nothing is folded until the
 * commit. Cancel leaves the review as it was; leaving the review withdraws
 * the dialog.
 *
 * Null while no review is open, and for a fold the dialog cannot work on
 * (in 3D, or a Collapse).
 */
export function useFoldOrderConstraints(
  session: FoldSessionSurface,
  step: FoldToolStep | null,
  resolution: FoldOrderResolution | null | undefined,
  placed: boolean,
  accept: ((completion: FoldCompletionChoice, stepKey: string) => boolean) | undefined
): FoldOrderConstraints | null {
  const active = resolution?.active === true;
  const { pending, withState, readOnly } = session;
  // The state the preview landed, held by the session until the step commits or moves on.
  const landing =
    step && pending.status === 'landed' && foldStepInputKey(pending.request) === step.key
      ? pending.state
      : null;
  const completion = step?.choices?.completion;
  const offer = active
    ? foldOrderConstrainOffer({
        op: step?.op ?? null,
        completion,
        placed,
        landed: landing !== null,
      })
    : null;

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{
    key: string;
    at: FoldOrderConstrainFailure;
  } | null>(null);
  const asking = useRef<AbortController | null>(null);
  // The dialog never outlives the review: leaving it, or putting the tool down, withdraws it.
  useEffect(() => {
    if (!active) asking.current?.abort();
  }, [active]);
  useEffect(() => () => asking.current?.abort(), []);

  const open = useCallback((): boolean => {
    if (offer !== 'ready' || !step || !landing || !completion || !accept) return false;
    if (busy || readOnly || asking.current) return false;
    const { key } = step;
    const asked = new AbortController();
    asking.current = asked;
    setBusy(true);
    setFailed(null);
    void (async () => {
      try {
        const opened = await withState(landing, (engine, state) =>
          engine.foldOrderOpening(state, completion)
        );
        if (asked.signal.aborted) return;
        if (opened.status !== 'answered' || opened.value.status !== 'ok') {
          setFailed({ key, at: 'open' });
          return;
        }
        const request = foldOrderRequest(
          opened.value,
          foldImportView(useWorkspaceStore.getState())
        );
        const answer = foldOrderAnswer(
          await openLayerOrderDialog(request, { signal: asked.signal })
        );
        if (asked.signal.aborted || answer.kind === 'none') return;
        // An Apply that changed nothing is the order previewed.
        let chosen = completion;
        if (answer.kind === 'chosen') {
          const picked = await withState(landing, (engine, state) =>
            engine.foldOrderPick(state, completion, answer.digest, answer.relations)
          );
          if (asked.signal.aborted) return;
          if (picked.status !== 'answered' || picked.value.status !== 'ok') {
            setFailed({ key, at: 'apply' });
            return;
          }
          chosen = picked.value.completion;
        }
        if (!accept(chosen, key)) setFailed({ key, at: 'apply' });
      } catch (error) {
        reportError(error, { surface: 'fold:order-constraints' });
        setFailed({ key, at: 'open' });
      } finally {
        if (asking.current === asked) asking.current = null;
        setBusy(false);
      }
    })();
    return true;
  }, [offer, step, landing, completion, accept, busy, readOnly, withState]);

  if (offer === null) return null;
  return {
    offer,
    busy,
    failed: failed && failed.key === step?.key ? failed.at : null,
    open,
    prefetch: prefetchLayerOrderDialog,
  };
}

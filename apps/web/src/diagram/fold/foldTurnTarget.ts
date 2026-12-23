/**
 * What a Fold turn step adds to the Diagram
 * (`implementation-plans/fold-3d-hold-still.md`, L19), for the Fold browser's
 * cards (`foldPull.ts`) and Send to Diagram (`foldBrowserActions.ts`) alike:
 *
 * - **A 2D turn** — Turn over, Rotate, and a 3D turn that is one of them
 *   (`foldTurnKind`) — is a turn between steps, drawn as its symbol.
 * - **Any other 3D turn** has no symbol: it is a step that pictures the state
 *   it leaves, said in the turn's words. That state is seen at the turn view,
 *   from the front and 50° up, as the turn chose how the model stands (L28,
 *   `foldStepCapture.ts`).
 *
 * A Diagram turn never goes back to Fold. Kept apart from `foldPull.ts`, which
 * is Fold's code behind the gateway, so Send to Diagram can ask without it.
 *
 * Pure: no React, no store, no engine.
 */
import {
  foldTurnKind,
  isLockedStep,
  type FoldModelTurnOp,
  type FoldStepNode,
} from '../../fold/document/foldSequenceDocument';
import type { FoldPullTarget } from './foldPull';

/** What turn step `step`, doing `op`, adds: its 2D turn, or the state it leaves as a step. */
export function foldTurnTarget(step: string, op: FoldModelTurnOp): FoldPullTarget {
  const turn = foldTurnKind(op);
  return turn ? { kind: 'turn', turn } : { kind: 'step', step, moment: 'after' };
}

/** Whether a step is a 3D turn the Diagram draws as a picture of the state it leaves ({@link foldTurnTarget}). */
export function picturesItsTurn(node: FoldStepNode | null | undefined): boolean {
  return (
    !!node &&
    !isLockedStep(node) &&
    node.op.kind === 'rotate-3d' &&
    foldTurnTarget(node.id, node.op).kind === 'step'
  );
}

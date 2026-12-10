/**
 * Apply in the 3D Rotate window (`implementation-plans/fold-3d-hold-still.md`,
 * sections 5 and 6, L12, L16): the whole pending turn T·P, recorded once as
 * one `rotate-3d` step — one undo entry — with the analytics that count it.
 *
 * The step stores the angles of T·P (`foldTurnOf`), each kept to a millionth
 * of a degree, so a turn has one spelling and a pure ring turn is never saved
 * as a `turn` or a `rotate`. A turn of 1e-7 rad or less is none: nothing is
 * recorded, and the window's Apply waits for one.
 *
 * While the step is added the turn holds on the picture it was made on
 * (`applyingFoldTurn`); once it is, the eye kept from before a Set upright
 * press follows the turn to the new step (`followFoldEye`), so an Undo right
 * after puts the eye back (L10), and Rotate is put down, as the flat Rotate's
 * Apply puts it down (L30). The turn holds on its picture with the tool down,
 * until the new state's own picture replaces it.
 */
import { trackFoldStepAdded } from '../../../analytics';
import {
  trackFoldModelTurned,
  type FoldModelTurnedAxes,
  type FoldModelTurnedInput,
} from '../../../analytics/trackFold';
import { reportError } from '../../../monitoring';
import { foldSession } from '../../../store/workspaceStore/foldSession';
import { refuseFoldStep } from '../../canvas/foldToolGate';
import { followFoldEye } from '../../canvas/placed/foldOrbitStore';
import type { FoldRotate3dOp, FoldTurn3d } from '../../document/foldSequenceDocument';
import { foldAddedPlacement } from '../../insert/foldInsertPlacement';
import type { FoldCommitOutcome } from '../../session/foldSession';
import { selectFoldCursorAtTip } from '../../session/foldSessionState';
import { foldTurnOf, isFoldTurnNone } from './foldTurnGimbal';
import {
  appliedFoldTurn,
  applyingFoldTurn,
  foldPendingTurnOf,
  foldTurnPending,
  foldTurnPendingOn,
  type FoldTurnInput,
  type FoldTurnPendingState,
  type FoldTurnPicture,
} from './foldTurnPending';

/** The step Apply adds for a pending turn: its angles, as a file keeps them; null for no turn at all. */
export function foldTurnStepOp(pending: FoldTurnPendingState | null): FoldRotate3dOp | null {
  const rotation = foldPendingTurnOf(pending);
  if (!rotation || isFoldTurnNone(rotation)) return null;
  return { kind: 'rotate-3d', turn: foldTurnOf(rotation) };
}

/** What made a turn, as `fold model turned` names it: the one input, or `mixed`. */
export function foldTurnInputOf(inputs: readonly FoldTurnInput[]): FoldModelTurnedInput {
  return inputs.length === 1 ? inputs[0]! : 'mixed';
}

/** Which of a stored turn's angles it turned, as `fold model turned` names them. */
export function foldTurnAxesOf(turn: FoldTurn3d): FoldModelTurnedAxes {
  const turned: FoldModelTurnedAxes[] = [];
  if (turn.frontBack !== 0) turned.push('front_back');
  if (turn.leftRight !== 0) turned.push('left_right');
  if (turn.spin !== 0) turned.push('spin');
  return turned.length === 1 ? turned[0]! : 'several';
}

/**
 * Whether the window's Apply is offered for the turn pending on `picture`:
 * there is a turn, not yet asked for. A ring in hand leaves it offered, so
 * the button does not flicker under a drag; Apply itself waits for the drop.
 */
export function canApplyFoldTurn(
  state: FoldTurnPendingState,
  picture: FoldTurnPicture | null
): boolean {
  const pending = foldTurnPendingOn(state, picture);
  return pending !== null && !pending.applied && foldTurnStepOp(pending) !== null;
}

/**
 * Add the turn pending on `picture` as one step, from the step on screen, and
 * once it is added put Rotate down (`putDown`, the tools' own). Whether a
 * step was asked for: false when no turn is pending there, a ring is in hand,
 * the turn is none, or the step on screen is not the active path's tip,
 * where a turn cannot go in (`implementation-plans/fold-insert-step.md`, D7;
 * the window says why). A refused or failed step leaves the turn pending, as
 * it was, and Rotate in hand; so does one a redo put a step after while it
 * folded, which a toast says.
 */
export function applyFoldTurn(
  commitStep: (op: FoldRotate3dOp) => Promise<FoldCommitOutcome>,
  picture: FoldTurnPicture | null,
  putDown: () => void
): boolean {
  const pending = foldTurnPendingOn(foldTurnPending().getState(), picture);
  if (!picture || !pending || pending.applied || pending.dragging) return false;
  const op = foldTurnStepOp(pending);
  if (!op) return false;
  if (!selectFoldCursorAtTip(foldSession().store.getState())) return false;
  const input = foldTurnInputOf(pending.inputs);
  // Where the step goes on the path, read before the commit moves the cursor onto it.
  const placement = foldAddedPlacement(foldSession().store.getState());
  applyingFoldTurn(picture);
  void commitStep(op).then(
    (outcome) => {
      if (outcome.status !== 'committed') {
        appliedFoldTurn(null);
        // A redo put a step back after the step on screen while the turn folded: said (D7).
        if (outcome.status === 'not-at-tip') refuseFoldStep('not_insertable');
        return;
      }
      followFoldEye(picture.cursor, outcome.stepId);
      appliedFoldTurn(outcome.stepId);
      // Applied first, so the turn the pane composes outlives the tool it is put down with.
      putDown();
      trackFoldStepAdded('rotate_3d', undefined, placement);
      trackFoldModelTurned(input, foldTurnAxesOf(op.turn));
    },
    (error: unknown) => {
      appliedFoldTurn(null);
      reportError(error, { surface: 'fold:commit' });
    }
  );
  return true;
}

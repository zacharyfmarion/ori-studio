/**
 * The 3D turn the Rotate tool has pending (`implementation-plans/fold-3d-hold-still.md`,
 * sections 5 and 6): the fields' turn T, Set upright's turn P under it, and
 * what made them, held outside React, as the tools' state is.
 *
 * A turn is pending at one step on screen, of one sequence. The pane shows
 * the model turned by T·P while that step is on screen; another step on
 * screen, or the tool put down, drops it (L8). Applied, it stays on the model
 * while the picture it was made on is still up and the step it added is on
 * screen, whatever tool is in hand — Apply puts Rotate down (L30) — so the
 * turn holds until the new state's own picture replaces it, in the same frame
 * (section 5, Apply); an Undo before then drops it.
 *
 * View state: never saved, never in undo. Only Apply records it, as one
 * `rotate-3d` step (`foldTurnCommit`).
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import type { FoldStateSummary } from '../../engine/foldEngineWire';
import {
  TURN_NONE,
  isTurnZero,
  pendingTurnRotation,
  withTurnRing,
  type TurnRing,
} from '../../../paper3d/turn/turnGimbal';
import type { TurnRingsTarget } from '../../../paper3d/turn/useTurnRings';

/** What made a turn, as `fold model turned` reports it (L16). */
export type FoldTurnInput = 'rings' | 'fields' | 'set_upright';

/** The picture a turn is made on: the sequence, the step on screen, and the state's summary the pane draws. */
export interface FoldTurnPicture {
  sequence: string;
  /** The step on screen; null for the sheet. */
  cursor: string | null;
  /** The summary of the state shown: the one object the pane's picture is drawn from. */
  summary: FoldStateSummary;
}

export interface FoldTurnPendingState {
  /** The picture the turn is pending on; null while none is. */
  on: FoldTurnPicture | null;
  /** T: the fields' turn, which the rings set too. */
  turn: FoldTurn3d;
  /** P: what Set upright presses made, in the display axes; null before any. */
  upright: Mat3 | null;
  /** What made the turn. */
  inputs: readonly FoldTurnInput[];
  /** The ring in hand, and its angle when it was taken: Esc puts it back, and Set upright waits. */
  dragging: { ring: TurnRing; start: number } | null;
  /**
   * Apply asked for: the turn holds on its picture whichever step is on
   * screen until the step is added (`step`), then only while that step is.
   */
  applied: { step: string | null } | null;
}

const NONE: FoldTurnPendingState = {
  on: null,
  turn: TURN_NONE,
  upright: null,
  inputs: [],
  dragging: null,
  applied: null,
};

let store: StoreApi<FoldTurnPendingState> | null = null;

/** The one pending turn. */
export function foldTurnPending(): StoreApi<FoldTurnPendingState> {
  store ??= createStore<FoldTurnPendingState>(() => NONE);
  return store;
}

/** Any part of the pending turn; the selector must return what the state holds. */
export function useFoldTurnPending<T>(selector: (state: FoldTurnPendingState) => T): T {
  return useStore(foldTurnPending(), selector);
}

/** Whether the turn in `state` is pending on `picture`: at the step it was made at, or, applied, on its picture. */
export function isFoldTurnOn(
  state: FoldTurnPendingState,
  picture: FoldTurnPicture | null
): boolean {
  const { on, applied } = state;
  if (!on || !picture || on.sequence !== picture.sequence) return false;
  // Pending: while its step is on screen, whichever picture of it is up.
  if (!applied) return on.cursor === picture.cursor;
  // Applied: on the picture it was made on until the new state's own replaces it. Asked for and
  // not yet added, the step on screen moves to the new step as it is added.
  if (on.summary !== picture.summary) return false;
  return applied.step === null || applied.step === picture.cursor;
}

/** The pending turn, when it is pending on this picture; null otherwise. */
export function foldTurnPendingOn(
  state: FoldTurnPendingState,
  picture: FoldTurnPicture | null
): FoldTurnPendingState | null {
  return isFoldTurnOn(state, picture) ? state : null;
}

/** The turn the model is shown with: T·P, or null when nothing turns it. */
export function foldPendingTurnOf(pending: FoldTurnPendingState | null): Mat3 | null {
  if (!pending) return null;
  if (!pending.upright && isTurnZero(pending.turn)) return null;
  return pendingTurnRotation(pending.turn, pending.upright);
}

/**
 * The state to change: the pending one on this picture, carried onto the
 * picture now up, or a fresh one there. Never an applied one.
 */
function on(state: FoldTurnPendingState, picture: FoldTurnPicture): FoldTurnPendingState {
  if (!isFoldTurnOn(state, picture) || state.applied) return { ...NONE, on: picture };
  return state.on === picture ? state : { ...state, on: picture };
}

const withInput = (inputs: readonly FoldTurnInput[], input: FoldTurnInput) =>
  inputs.includes(input) ? inputs : [...inputs, input];

/** Set one ring's angle on this picture, from a ring or a field. */
export function setFoldTurnRing(
  picture: FoldTurnPicture,
  ring: TurnRing,
  degrees: number,
  input: FoldTurnInput
): void {
  foldTurnPending().setState((state) => {
    const now = on(state, picture);
    const turn = withTurnRing(now.turn, ring, degrees);
    if (turn[ring] === now.turn[ring]) return now;
    return { ...now, turn, inputs: withInput(now.inputs, input) };
  });
}

/** A ring taken in hand on this picture at its angle now, degrees, which is returned. */
export function takeFoldRing(picture: FoldTurnPicture, ring: TurnRing): number {
  const now = on(foldTurnPending().getState(), picture);
  foldTurnPending().setState({ ...now, dragging: { ring, start: now.turn[ring] } }, true);
  return now.turn[ring];
}

/** The ring in hand let go where it is. */
export function releaseFoldRing(): void {
  foldTurnPending().setState((state) =>
    state.dragging === null ? state : { ...state, dragging: null }
  );
}

/** The ring in hand put back where its drag began (Esc during a drag, L7). Whether one was in hand. */
export function cancelFoldRingDrag(): boolean {
  const { dragging } = foldTurnPending().getState();
  if (!dragging) return false;
  foldTurnPending().setState((state) => ({
    ...state,
    turn: { ...state.turn, [dragging.ring]: dragging.start },
    dragging: null,
  }));
  return true;
}

/**
 * The pending turn as the rings' drag reads and puts it back (`useTurnRings`'s
 * target, `implementation-plans/pose-floor-rotation.md`, section 3): a ring is
 * in hand while `dragging` holds one, and a second finger puts it back as Esc
 * does (`cancelFoldRingDrag`).
 */
export const FOLD_TURN_RINGS_TARGET: TurnRingsTarget = {
  dragging: () => foldTurnPending().getState().dragging !== null,
  cancelDrag: () => {
    cancelFoldRingDrag();
  },
};

/**
 * A Set upright press on this picture (section 6): P becomes `upright`, the
 * eye's turn after T·P (`foldUprightAfter`), and T goes back to none, so the
 * fields and the rings measure from the new upright.
 */
export function pressFoldUpright(picture: FoldTurnPicture, upright: Mat3): void {
  foldTurnPending().setState((state) => {
    const now = on(state, picture);
    return {
      ...now,
      turn: TURN_NONE,
      upright,
      inputs: withInput(now.inputs, 'set_upright'),
      dragging: null,
    };
  });
}

/** Apply asked for on this picture: the turn holds on it while the step is added. */
export function applyingFoldTurn(picture: FoldTurnPicture): void {
  foldTurnPending().setState((state) =>
    isFoldTurnOn(state, picture) && !state.applied
      ? { ...state, on: picture, dragging: null, applied: { step: null } }
      : state
  );
}

/** The step Apply added (`step`), or none (null): a turn refused stays pending, as it was. */
export function appliedFoldTurn(step: string | null): void {
  foldTurnPending().setState((state) => {
    if (!state.applied) return state;
    return step === null ? { ...state, applied: null } : { ...state, applied: { step } };
  });
}

/** Nothing pending: Cancel, the tool put down, another step on screen. */
export function dropFoldTurn(): void {
  if (foldTurnPending().getState() !== NONE) foldTurnPending().setState(NONE, true);
}

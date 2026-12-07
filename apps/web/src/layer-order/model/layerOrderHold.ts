/**
 * The Hold still pin's rules (`implementation-plans/hold-still-face.md`,
 * D2–D5 and build decisions 3 and 8): what a pick does to the view, the turn
 * Apply hands back, and what the panes draw for the pin. The reducer routes
 * the pin's actions (`layerOrderReducer.ts`); these are the rules it routes
 * them by, and the selectors the panes' binding reads.
 *
 * - **A pick is a pose.** Holding another face never changes the order on
 *   screen inside the dialog (D6): a fold from that face is the session's
 *   moved rigidly. So its picture is the session's own, from the side the
 *   face shows its front from and turned, which the open worked out for every
 *   face (the open facts' `holds`, `panes/layerHoldPose.ts`). Its back is the
 *   session's picture from the other side, turned the other way: the kernel
 *   draws a fold's back as its front mirrored after the camera's turn, so
 *   that mirror reverses the turn.
 * - **A pick starts the pose over** (D5): the face held as a fold from it
 *   draws it, at the host's rest turn, from the host's rest side
 *   (`LayerHoldState.restSide`): its front for Edit and the Diagram, the side
 *   Fold's sequence starts from for Fold. Side then reads that side
 *   whichever side of the session's fold it is (`seenSide`): the stacks, the
 *   stepper and the verbs keep reading the session's own sides.
 * - **Turns.** The view's turn is in the host's terms (`LayerView.turnDeg`):
 *   clockwise on screen from the host's side, the other way round from the
 *   other. A pose's is the pane's, from the side its face shows its front
 *   from. Apply hands a moved hold's turn back in the new fold's terms,
 *   clockwise from its rest side: right after a pick, the rest turn; each
 *   press of Rotate since moves it as the pane shows it.
 *
 * Pure: no React, no store, no engine calls.
 */
import type { LayerFace, LayerHoldPose, LayerSide, LayerSpot } from './layerOrderEngineFacts';
import {
  wrapTurn,
  type LayerHeld,
  type LayerHeldMove,
  type LayerHoldState,
  type LayerOrderDialogState,
  type LayerView,
} from './layerOrderState';

/** The other side of the paper. */
export function otherSide(side: LayerSide): LayerSide {
  return side === 'front' ? 'back' : 'front';
}

/**
 * A turn given from one side of the paper, `turnDeg` clockwise on screen
 * from `hostSide` (the host's, say), as the folded pane turns the paper seen
 * from `side`: the same from that side, the other way round from the other
 * (`panes/layerPaneFigure.ts`'s `paneTurnDeg`). Its own inverse.
 */
export function turnSeenFrom(turnDeg: number, hostSide: LayerSide, side: LayerSide): number {
  const turn = wrapTurn(turnDeg);
  return side === hostSide ? turn : wrapTurn(360 - turn);
}

/** Two turns the same, to a hair. */
export function sameTurn(a: number, b: number): boolean {
  const apart = wrapTurn(a - b);
  return apart < 1e-6 || apart > 360 - 1e-6;
}

function sameSpot(a: LayerSpot | null, b: LayerSpot | null): boolean {
  return a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y);
}

/** Two holds the same: the same face, by the same spot. */
export function sameHeld(a: LayerHeld, b: LayerHeld): boolean {
  return a.face === b.face && sameSpot(a.spot, b.spot);
}

/** What the pin's view reads of the state: the hold, the view, the host's turn and the figure's poses. */
export type LayerHoldReads = Pick<LayerOrderDialogState, 'hold' | 'view' | 'hostTurn' | 'figure'>;

/** Face `face`'s pose held still, when the session's scenes gave one; null for none, or no face. */
export function holdPoseOf(
  state: Pick<LayerOrderDialogState, 'figure'>,
  face: LayerFace | null
): LayerHoldPose | null {
  if (face === null) return null;
  return state.figure?.holds?.[face] ?? null;
}

/** The pose of the face held now. */
function heldPose(state: Pick<LayerOrderDialogState, 'hold' | 'figure'>): LayerHoldPose | null {
  return holdPoseOf(state, state.hold?.held.face ?? null);
}

/** What a pick's pose reads of the pin: the host's rest turn and the side it is from. */
export type LayerHoldRest = Pick<LayerHoldState, 'restTurnDeg' | 'restSide'>;

/**
 * The view's side and turn that show `pose`'s face held still with its pose
 * started over (D5): seen from the host's rest side of a fold from it, and
 * turned by the host's rest turn from there, in the host's terms.
 *
 * From the side the face shows its front from, the pane turned by
 * `pose.paneTurnDeg` draws a fold from the face as it draws its front, and
 * the rest turn adds to that as the front sees it (a turn from the back is
 * the other way round). From the other side of the session's fold, that same
 * turn of the paper shows the fold's back turned by the rest turn: what a
 * back rest shows.
 */
export function heldViewOf(
  pose: LayerHoldPose,
  hostSide: LayerSide,
  rest: LayerHoldRest
): { readonly side: LayerSide; readonly turnDeg: number } {
  // The paper's turn as seen from the side the face shows its front from.
  const pane = wrapTurn(pose.paneTurnDeg + turnSeenFrom(rest.restTurnDeg, rest.restSide, 'front'));
  const side = rest.restSide === 'front' ? pose.side : otherSide(pose.side);
  return { side, turnDeg: turnSeenFrom(pane, pose.side, hostSide) };
}

/**
 * The view's turn in the held face's fold's terms: clockwise on screen from
 * that fold's rest side (`LayerHoldState.restSide`), whichever side the view
 * shows now. Its front is the side of the session's the face shows its front
 * from; its back the other. Right after a pick it is the host's rest turn.
 * Null when the held face has no pose.
 */
export function heldTurnDeg(state: LayerOrderDialogState): number | null {
  const { hold } = state;
  const pose = heldPose(state);
  if (!hold || !pose) return null;
  const fromFront = wrapTurn(
    turnSeenFrom(state.view.turnDeg, state.hostTurn.side, pose.side) - pose.paneTurnDeg
  );
  return turnSeenFrom(fromFront, 'front', hold.restSide);
}

/** The held face shows its front from the session's back: the view's sides read the other way round (D5). */
export function heldTurnedOver(state: Pick<LayerOrderDialogState, 'hold' | 'figure'>): boolean {
  return heldPose(state)?.side === 'back';
}

/**
 * The side the Side control and the panes' words read: the view's, as seen
 * from the held face's front. Right after a pick, the host's rest side.
 */
export function seenSide(
  state: Pick<LayerOrderDialogState, 'hold' | 'figure' | 'view'>
): LayerSide {
  return heldTurnedOver(state) ? otherSide(state.view.side) : state.view.side;
}

/**
 * The view the panes draw, and whether its sides read the other way round:
 * while the pin is armed and points at a face with a pose, the figure held
 * by that face (a preview, nowhere in the state's view); else the view.
 */
export function holdView(state: LayerHoldReads): LayerView & { readonly turnedOver: boolean } {
  const { hold, view } = state;
  const preview = hold?.armed ? holdPoseOf(state, hold.preview) : null;
  if (hold && preview) {
    return {
      ...view,
      ...heldViewOf(preview, state.hostTurn.side, hold),
      turnedOver: preview.side === 'back',
    };
  }
  return { ...view, turnedOver: heldTurnedOver(state) };
}

/** The pin's controls, on the crease pattern pane's bar. */
export interface LayerHoldControls {
  /** Pressed: the next face picked is held. */
  readonly armed: boolean;
  /** It can be pressed: the session is open, with a pose for its faces. */
  readonly enabled: boolean;
}

/** The pin's controls; null when the host offers no pin. */
export function holdControls(state: LayerOrderDialogState): LayerHoldControls | null {
  if (!state.hold) return null;
  return { armed: state.hold.armed, enabled: holdOffered(state) };
}

/** The pin can be pressed: the session open, with poses for its faces. */
export function holdOffered(state: LayerOrderDialogState): boolean {
  return (
    state.hold !== null && state.phase.kind === 'open' && (state.figure?.holds ?? null) !== null
  );
}

/** The faces a pick takes while the pin is armed: every face with a pose. */
export function holdPickable(state: LayerOrderDialogState): LayerFace[] {
  const holds = state.figure?.holds ?? [];
  return holds.flatMap((pose, face) => (pose ? [face] : []));
}

/** The pin pressed or let go (`hold_armed`): a view toggle. Pressed only while it can be; let go, it previews nothing. */
export function armedHold(state: LayerOrderDialogState, on: boolean): LayerOrderDialogState {
  const { hold } = state;
  if (!hold) return state;
  const armed = on && holdOffered(state);
  if (hold.armed === armed && hold.preview === null) return state;
  return { ...state, hold: { ...hold, armed, preview: null } };
}

/**
 * The pin pressed for a host that asked for it pressed as the dialog opens
 * (`LayerOrderHeld.armed`, the Diagram's Pick): once, as soon as the session
 * can offer it (`holdOffered`), and never again however often it opens. A
 * view toggle, as a press is: it adds nothing to the undo history. Until the
 * session can offer the pin, the ask waits, and the pin stays let go.
 */
export function armedAsOpened(state: LayerOrderDialogState): LayerOrderDialogState {
  const { hold } = state;
  if (!hold?.armOnOpen || !holdOffered(state)) return state;
  return { ...state, hold: { ...hold, armed: true, armOnOpen: false, preview: null } };
}

/**
 * An open or a restore answered (`opened`, Try again and Keep trying
 * included): the rows are put back as it answered and the undo history is
 * emptied, so a hold the pin moved goes back with them to the face the
 * dialog opened holding, and the view to the host's side and turn. Kept, it
 * would be a pick Apply still writes and undo can no longer take back (D3).
 * The pin stays pressed or let go as it was. A first open holds the face it
 * opened holding, and is unchanged.
 */
export function heldPutBack(state: LayerOrderDialogState): LayerOrderDialogState {
  const { hold } = state;
  if (!hold || sameHeld(hold.held, hold.opened)) return state;
  return {
    ...state,
    hold: { ...hold, held: hold.opened, preview: null },
    view: { ...state.view, side: state.hostTurn.side, turnDeg: state.hostTurn.deg },
  };
}

/**
 * A crease pattern face pointed at while the pin is armed: the folded pane
 * previews the figure held by it, when it has a pose (D3). None else.
 */
export function previewedHold(
  state: LayerOrderDialogState,
  face: LayerFace | null
): LayerOrderDialogState {
  const { hold } = state;
  if (!hold?.armed) return state;
  const preview = holdPoseOf(state, face) ? face : null;
  return hold.preview === preview ? state : { ...state, hold: { ...hold, preview } };
}

/**
 * What Apply hands on: the face the pin moved the hold to, when it is
 * another than the one the dialog opened holding, with the spot that holds
 * it, whether it lies on the other side of the paper from the face the
 * session's fold holds, and the view's turn in a fold from it, from the
 * host's rest side (`heldTurnDeg`). Null otherwise, Apply's answer then as
 * without a pin.
 */
export function heldMoveOf(state: LayerOrderDialogState): LayerHeldMove | null {
  const { hold } = state;
  if (!hold || sameHeld(hold.held, hold.opened) || hold.held.spot === null) return null;
  const pose = holdPoseOf(state, hold.held.face);
  const turnDeg = heldTurnDeg(state);
  if (!pose || turnDeg === null) return null;
  return { face: hold.held.face, spot: hold.held.spot, sideChanged: pose.side === 'back', turnDeg };
}

/**
 * The inspector's model in the panes' terms (`implementation-plans/layer-order-dialog.md`,
 * row U10): what U8's `LayerOrderPanes` is handed — the view, the faces
 * marked by role, the order to draw — read from U9's selectors
 * (`model/layerOrderSelectors.ts`). The panes know nothing of the sentence or
 * the list; this is where the model's roles become theirs.
 *
 * - **What follows the pointer** is a face pointed at on a pane, or a builder
 *   slot's or a constraint row's faces: the slot's (every picked object, for
 *   the object slot) and the row's light as a row's do, the face under the
 *   pointer as the one pointed at.
 * - **Undecided** spots are read only while the view's switch is on: on a
 *   large figure they are a walk over every spot.
 * - **D19:** the face the host's order puts inside a fold lights as a row's
 *   faces do, and the fold's crease along its line, while nothing else is
 *   lit or while the notice is pointed at.
 * - **The Hold still pin** (D2–D5): while it is pressed, the panes show its
 *   pick alone, every face with a pose on offer and the one pointed at lit;
 *   the sentence's marks step aside until it lets go. The folded pane shows
 *   the figure held by the crease pattern face pointed at; the crease pattern
 *   dots the face held.
 *
 * Pure: no React, no store, no engine.
 */
import type { LayerFace } from '../engine/faceIndex';
import type { LayerSidesStacks } from '../model/layerOrderEngineFacts';
import { holdPickable, holdPoseOf, holdView, type LayerHoldReads } from '../model/layerOrderHold';
import { displayedStacks, openNotice, openSpotsOf, paneMarks } from '../model/layerOrderSelectors';
import type { LayerOrderDialogState, LayerView } from '../model/layerOrderState';
import { NO_FACE_MARKS, type LayerFaceMarks, type LayerPaneHeld, type LayerPanesView } from '../panes/layerPaneMarks';

const NO_FACES: readonly LayerFace[] = [];
const NO_SPOTS = { front: [], back: [] } as const;

/** A model view in the panes' terms, with whether its sides read the other way round. */
function panesViewOf(view: LayerView, turnedOver: boolean): LayerPanesView {
  return {
    side: view.side,
    xray: view.xray,
    undecided: view.openSpots,
    turnDeg: view.turnDeg,
    ...(turnedOver ? { turnedOver: true } : {}),
  };
}

/**
 * The view as the title row's tools read and change it: the model's side,
 * X-ray and turn, and its Undecided switch, its sides read from the held
 * face's front. Never a preview, which is the pointer's, not the view's.
 */
export function layerOrderView(view: LayerView, turnedOver: boolean): LayerPanesView {
  return panesViewOf(view, turnedOver);
}

/**
 * The view the panes draw: the model's, or while the pin previews a face,
 * the figure held by it.
 */
export function layerOrderPanesView(state: LayerHoldReads): LayerPanesView {
  const view = holdView(state);
  return panesViewOf(view, view.turnedOver);
}

/** The face the crease pattern dots, held still, and its spot; null when the host offers no pin. */
export function layerOrderHeldMark(state: LayerOrderDialogState): LayerPaneHeld | null {
  const held = state.hold?.held;
  return held ? { face: held.face, spot: held.spot ? { x: held.spot.x, y: held.spot.y } : null } : null;
}

/** The pin's pick, alone: every face it can hold on offer, the one pointed at lit. */
function holdMarks(state: LayerOrderDialogState): LayerFaceMarks {
  const pointed = state.hover.face !== null && holdPoseOf(state, state.hover.face) ? state.hover.face : null;
  return { ...NO_FACE_MARKS, picking: 'hold', pickable: holdPickable(state), pointed };
}

/** The face D19's notice names, lit while nothing else is: the one the host's order puts inside a fold. */
export function noticeFaces(state: LayerOrderDialogState): readonly LayerFace[] {
  const notice = openNotice(state);
  if (notice?.key !== 'host_order_cant_fold' || notice.face === null) return NO_FACES;
  return [notice.face];
}

/** The crease D19's notice names, as the two faces it joins: lit with its face. */
export function noticeCrease(state: LayerOrderDialogState): readonly [LayerFace, LayerFace] | null {
  const notice = openNotice(state);
  return notice?.key === 'host_order_cant_fold' ? notice.crease : null;
}

/**
 * The faces the panes mark, by role, for `state`. `noticeLit` is whether the
 * D19 notice is pointed at, which lights its faces whatever else is marked.
 */
export function layerOrderFaceMarks(state: LayerOrderDialogState, noticeLit = false): LayerFaceMarks {
  if (state.hold?.armed) return holdMarks(state);
  const marks = paneMarks(state);
  const { hover } = state;
  const slotLit = hover.slot !== null ? marks.lit : NO_FACES;
  const pointed = hover.slot === null && hover.row === null ? (marks.lit[0] ?? null) : null;
  const quiet =
    state.sentence.subject === null && hover.face === null && hover.row === null && hover.slot === null && marks.danger.length === 0;
  const noticeShown = noticeLit || quiet;
  const notice = noticeShown ? noticeFaces(state) : NO_FACES;
  const row = Array.from(new Set([...marks.rowFaces, ...slotLit, ...notice]));
  return {
    picking: marks.active,
    pickable: marks.pickable,
    subject: marks.subject,
    objects: marks.picked,
    pointed,
    row,
    clash: marks.danger,
    clashStrong: marks.dangerStrong,
    changed: marks.changed,
    flash: marks.flash,
    undecided: state.view.openSpots ? { front: openSpotsOf(state, 'front'), back: openSpotsOf(state, 'back') } : NO_SPOTS,
    crease: noticeShown ? noticeCrease(state) : null,
  };
}

/**
 * The order the folded pane draws: a fitting preview's, else the order on
 * screen; null before the open. While the Hold still pin is pressed the
 * sentence steps aside, its preview with it: the order on screen.
 */
export function layerOrderPanesStacks(state: LayerOrderDialogState): LayerSidesStacks | null {
  return state.hold?.armed ? state.shown : displayedStacks(state);
}

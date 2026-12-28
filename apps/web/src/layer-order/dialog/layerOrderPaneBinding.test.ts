import { describe, expect, it } from 'vitest';
import { heldTurnedOver } from '../model/layerOrderHold';
import {
  BACK_PIN,
  HOLDS,
  PIN,
  dispatch,
  fits,
  openFactsOf,
  opened,
  picked,
} from '../model/layerOrderModel.fixtures';
import { NO_FACE_MARKS, sideSeen } from '../panes/layerPaneMarks';
import {
  layerOrderFaceMarks,
  layerOrderHeldMark,
  layerOrderPanesStacks,
  layerOrderPanesView,
  layerOrderView,
} from './layerOrderPaneBinding';

/** Opened on a host order that puts face 3 inside the fold at the crease of faces 0 and 2 (D19). */
const inside = () =>
  opened(
    openFactsOf({
      openedOn: { kind: 'closest', moved: 4, ignored: 0, inside: { face: 3, crease: [0, 2] } },
    })
  ).state;

describe('the D19 notice on the panes', () => {
  it('lights the face inside the fold and its crease while nothing else is lit', () => {
    const marks = layerOrderFaceMarks(inside());
    expect(marks.row).toEqual([3]);
    expect(marks.crease).toEqual([0, 2]);
  });

  it('steps aside once a face is picked, and comes back while the notice is pointed at', () => {
    const picking = dispatch(inside(), { type: 'face_picked', face: 2, origin: 'pattern' }).state;
    const quiet = layerOrderFaceMarks(picking);
    expect(quiet.row).not.toContain(3);
    expect(quiet.crease).toBeNull();
    const lit = layerOrderFaceMarks(picking, true);
    expect(lit.row).toContain(3);
    expect(lit.crease).toEqual([0, 2]);
  });

  it('marks no crease when the engine names none, or the order folds', () => {
    const named = opened(
      openFactsOf({ openedOn: { kind: 'closest', moved: 4, ignored: 0 } })
    ).state;
    expect(layerOrderFaceMarks(named).crease).toBeNull();
    expect(layerOrderFaceMarks(named).row).toEqual([]);
    expect(layerOrderFaceMarks(opened().state).crease).toBeNull();
  });
});

describe('the Hold still pin on the panes', () => {
  const pinned = () => opened(openFactsOf({ holds: HOLDS }), PIN).state;

  it('while pressed, the panes show its pick alone: every face it can hold, the one pointed at lit, the sentence’s marks aside', () => {
    const building = picked(pinned(), 0, 2).state;
    expect(layerOrderFaceMarks(building).subject).toBe(0);
    const pressed = dispatch(building, { type: 'hold_armed', on: true }).state;
    const pointing = dispatch(pressed, { type: 'face_hovered', face: 3, origin: 'folded' }).state;
    expect(layerOrderFaceMarks(pointing)).toEqual({
      ...NO_FACE_MARKS,
      picking: 'hold',
      pickable: [0, 1, 2, 3, 4, 6],
      pointed: 3,
    });
    // A face with no pose is not on offer, so it lights nothing.
    expect(
      layerOrderFaceMarks(
        dispatch(pressed, { type: 'face_hovered', face: 5, origin: 'pattern' }).state
      ).pointed
    ).toBeNull();
    // Let go, the sentence's marks come back.
    expect(
      layerOrderFaceMarks(dispatch(pointing, { type: 'hold_armed', on: false }).state).subject
    ).toBe(0);
  });

  it('while pressed, the folded pane draws the order on screen, not the sentence’s preview', () => {
    const previewing = fits(picked(pinned(), 0, 2)).state;
    expect(layerOrderPanesStacks(previewing)).not.toBe(previewing.shown);
    const pressed = dispatch(previewing, { type: 'hold_armed', on: true }).state;
    expect(layerOrderPanesStacks(pressed)).toBe(pressed.shown);
    expect(
      layerOrderPanesStacks(dispatch(pressed, { type: 'hold_armed', on: false }).state)
    ).not.toBe(pressed.shown);
  });

  it('the panes draw the face pointed at held still; the title row’s view stays the model’s until a pick', () => {
    const pressed = dispatch(pinned(), { type: 'hold_armed', on: true }).state;
    const still = { side: 'front', xray: false, undecided: false, turnDeg: 30 };
    expect(layerOrderPanesView(pressed)).toEqual(still);
    const pointing = dispatch(pressed, { type: 'face_hovered', face: 1, origin: 'pattern' }).state;
    expect(layerOrderPanesView(pointing)).toEqual({
      side: 'back',
      xray: false,
      undecided: false,
      turnDeg: 240,
      turnedOver: true,
    });
    // A preview is the pointer's: Side, X-ray and Undecided read and change the model's view.
    expect(layerOrderView(pointing.view, heldTurnedOver(pointing))).toEqual(still);
    const held = dispatch(pointing, { type: 'face_picked', face: 1, origin: 'pattern' }).state;
    const turnedOver = {
      side: 'back',
      xray: false,
      undecided: false,
      turnDeg: 240,
      turnedOver: true,
    };
    expect(layerOrderPanesView(held)).toEqual(turnedOver);
    expect(layerOrderView(held.view, heldTurnedOver(held))).toEqual(turnedOver);
  });

  it('for a host that shows a fold held anew from its back, the panes draw the face pointed at from its back (P1)', () => {
    const pressed = dispatch(opened(openFactsOf({ holds: HOLDS }), BACK_PIN).state, {
      type: 'hold_armed',
      on: true,
    }).state;
    const still = { side: 'back', xray: false, undecided: false, turnDeg: 30 };
    expect(layerOrderPanesView(pressed)).toEqual(still);
    // Face 1 shows its front from the session's back: its back is the session's front, read as Back.
    const pointing = dispatch(pressed, { type: 'face_hovered', face: 1, origin: 'pattern' }).state;
    const fromBack = {
      side: 'front',
      xray: false,
      undecided: false,
      turnDeg: 60,
      turnedOver: true,
    };
    expect(layerOrderPanesView(pointing)).toEqual(fromBack);
    expect(sideSeen(layerOrderPanesView(pointing))).toBe('back');
    // Face 2 shows its front from the session's front: its back is the session's back.
    const other = dispatch(pressed, { type: 'face_hovered', face: 2, origin: 'pattern' }).state;
    expect(layerOrderPanesView(other)).toEqual({ ...still, turnDeg: 120 });
    // The title row's view stays the model's until a pick, then reads as the preview did.
    expect(layerOrderView(pointing.view, heldTurnedOver(pointing))).toEqual(still);
    const held = dispatch(pointing, { type: 'face_picked', face: 1, origin: 'pattern' }).state;
    expect(layerOrderView(held.view, heldTurnedOver(held))).toEqual(fromBack);
  });

  it('dots the face held; nothing for a host that offers no pin', () => {
    expect(layerOrderHeldMark(pinned())).toEqual({ face: 0 });
    const held = dispatch(dispatch(pinned(), { type: 'hold_armed', on: true }).state, {
      type: 'face_picked',
      face: 4,
      origin: 'pattern',
    }).state;
    expect(layerOrderHeldMark(held)).toEqual({ face: 4 });
    expect(layerOrderHeldMark(opened().state)).toBeNull();
  });
});

/**
 * The Hold still pin in the inspector model (`implementation-plans/hold-still-face.md`,
 * D2–D5, build decision 8, and P1–P2 of its Diagram and Fold pins): pressing
 * it, the preview, a pick, its undo and redo, what Apply hands back, a host's
 * rest side, and a pin that opens pressed. On the model fixture's seven
 * faces, with a pose for each but face 5, as the open's facts would give them.
 */
import { describe, expect, it } from 'vitest';
import { paneTurnDeg } from '../panes/layerPaneFigure';
import type { LayerHoldPose, LayerSide } from './layerOrderEngineFacts';
import {
  heldMoveOf,
  heldTurnDeg,
  heldViewOf,
  holdControls,
  holdView,
  otherSide,
  sameTurn,
  seenSide,
  turnSeenFrom,
} from './layerOrderHold';
import {
  BACK_PIN,
  HOLDS,
  INIT,
  PIN,
  carried,
  dispatch,
  effectsOf,
  holdSpot as spot,
  lastOf,
  openFactsOf,
  opened,
  picked,
  play,
  type Played,
} from './layerOrderModel.fixtures';
import { canTravel, currentStepBy, initLayerOrderDialog } from './layerOrderReducer';
import { listControls } from './layerOrderSelectors';
import type { LayerOrderDialogInit, LayerOrderDialogState } from './layerOrderState';

function withPin(init: Partial<LayerOrderDialogInit> = {}): Played {
  return opened(openFactsOf({ holds: HOLDS }), { ...PIN, ...init });
}

const armed = (state: LayerOrderDialogState) =>
  dispatch(state, { type: 'hold_armed', on: true }).state;

describe('the pin’s turns', () => {
  const SIDES: readonly LayerSide[] = ['front', 'back'];
  const POSES: readonly LayerHoldPose[] = [
    { side: 'front', paneTurnDeg: 0, spot: spot(0) },
    { side: 'front', paneTurnDeg: 270, spot: spot(0) },
    { side: 'back', paneTurnDeg: 90, spot: spot(0) },
    { side: 'back', paneTurnDeg: 37.5, spot: spot(0) },
  ];

  it('a turn seen from the other side is the other way round, and its own inverse', () => {
    expect(turnSeenFrom(30, 'front', 'front')).toBe(30);
    expect(turnSeenFrom(30, 'front', 'back')).toBe(330);
    expect(turnSeenFrom(turnSeenFrom(75, 'back', 'front'), 'back', 'front')).toBe(75);
    expect(turnSeenFrom(0, 'front', 'back')).toBe(0);
  });

  it.each(
    SIDES.flatMap((restSide) =>
      SIDES.flatMap((hostSide) => POSES.map((pose) => ({ restSide, hostSide, pose })))
    )
  )(
    'a pick’s view hands back the rest turn in the new fold’s terms: a rest from the $restSide, host from the $hostSide, a pose from the $pose.side',
    ({ restSide, hostSide, pose }) => {
      const base = withPin({ side: hostSide }).state;
      for (const restTurnDeg of [0, 30, 350]) {
        const view = heldViewOf(pose, hostSide, { restTurnDeg, restSide });
        // The rest side of a fold from the face: the session's side its front is on, or the other one.
        expect(view.side).toBe(restSide === 'front' ? pose.side : otherSide(pose.side));
        // The pane turns the session's picture from there as a fold from the face draws that side at the
        // rest turn: its front turned on from the pose, its back the other way round (the kernel's back is
        // its front mirrored after the camera's turn).
        const pane = paneTurnDeg(view.turnDeg, hostSide, view.side);
        const expected =
          restSide === 'front' ? pose.paneTurnDeg + restTurnDeg : restTurnDeg - pose.paneTurnDeg;
        expect(sameTurn(pane, expected), `pane ${pane}, expected ${expected}`).toBe(true);
        const held: LayerOrderDialogState = {
          ...base,
          view: { ...base.view, ...view },
          hold: { ...base.hold!, restTurnDeg, restSide, held: { face: 1, spot: spot(1) } },
          figure: { ...base.figure!, holds: [null, pose] },
        };
        expect(heldTurnDeg(held)).toBeCloseTo(restTurnDeg, 9);
        // Side reads the rest side, whichever side of the session's fold that is.
        expect(seenSide(held)).toBe(restSide);
      }
    }
  );
});

describe('the Hold still pin', () => {
  it('is not there for a host that offers none', () => {
    const { state } = opened(openFactsOf({ holds: HOLDS }));
    expect(state.hold).toBeNull();
    expect(holdControls(state)).toBeNull();
    expect(dispatch(state, { type: 'hold_armed', on: true }).state).toBe(state);
  });

  it('can be pressed once the session is open with poses, and pressed again lets go (D3)', () => {
    const start = initLayerOrderDialog({ ...INIT, ...PIN });
    expect(holdControls(start.state)).toEqual({ armed: false, enabled: false });
    // Not yet open: nothing to pick.
    expect(dispatch(start.state, { type: 'hold_armed', on: true }).state.hold?.armed).toBe(false);
    // Open, but the scenes gave no poses.
    expect(armed(opened(openFactsOf(), PIN).state).hold?.armed).toBe(false);

    const on = armed(withPin().state);
    expect(holdControls(on)).toEqual({ armed: true, enabled: true });
    const off = dispatch(on, { type: 'hold_armed', on: false });
    expect(off.state.hold?.armed).toBe(false);
    // A view toggle: no undo step, no effect.
    expect(off.effects).toEqual([]);
    expect(listControls(off.state).undo).toBe(false);
  });

  it('previews the figure held by the crease pattern face pointed at, never by the folded pane’s', () => {
    const on = armed(withPin().state);
    const pointing = dispatch(on, { type: 'face_hovered', face: 2, origin: 'pattern' }).state;
    expect(pointing.hold?.preview).toBe(2);
    // Face 2's pose: from the front, its pane turn and the host's rest turn.
    expect(holdView(pointing)).toMatchObject({ side: 'front', turnDeg: 300, turnedOver: false });
    // Nothing the model keeps moved: a preview is the panes'.
    expect(pointing.view).toEqual(on.view);

    const folded = dispatch(pointing, { type: 'face_hovered', face: 3, origin: 'folded' }).state;
    expect(folded.hold?.preview).toBe(2);
    expect(folded.hover.face).toBe(3);

    const back = dispatch(folded, { type: 'face_hovered', face: 1, origin: 'pattern' }).state;
    expect(holdView(back)).toMatchObject({ side: 'back', turnDeg: 240, turnedOver: true });
    // A face with no pose previews nothing; off the paper, nothing.
    expect(
      dispatch(back, { type: 'face_hovered', face: 5, origin: 'pattern' }).state.hold?.preview
    ).toBeNull();
    expect(
      dispatch(back, { type: 'face_hovered', face: null, origin: 'pattern' }).state.hold?.preview
    ).toBeNull();
    // Let go, it previews nothing.
    expect(dispatch(back, { type: 'hold_armed', on: false }).state.hold?.preview).toBeNull();
  });

  it('previews nothing while it is not pressed', () => {
    const { state } = withPin();
    const pointing = dispatch(state, { type: 'face_hovered', face: 2, origin: 'pattern' }).state;
    expect(pointing.hold?.preview).toBeNull();
    expect(holdView(pointing)).toEqual({ ...state.view, turnedOver: false });
  });

  describe('a pick', () => {
    it('holds the face by the spot inside it, starts its pose over, lets the pin go, and is one undo step', () => {
      const on = armed(withPin().state);
      const step = dispatch(on, { type: 'face_picked', face: 1, origin: 'pattern', adds: true });
      const { state } = step;
      expect(state.hold).toMatchObject({
        armed: false,
        preview: null,
        held: { face: 1, spot: spot(1) },
      });
      // From the side face 1 shows its front from, at the rest turn: Side reads Front (D5).
      expect(state.view).toMatchObject({ side: 'back', turnDeg: 240 });
      expect(seenSide(state)).toBe('front');
      expect(heldTurnDeg(state)).toBe(30);
      expect(listControls(state).undo).toBe(true);
      // The stepper steps by another side now: its position is read again. Nothing else asks the engine.
      expect(step.effects.map((effect) => effect.type)).toEqual(['solutions_position']);
    });

    it('never touches the sentence, a plain click’s add included', () => {
      const building = picked(withPin().state, 0, 2).state;
      const held = dispatch(armed(building), {
        type: 'face_picked',
        face: 4,
        origin: 'pattern',
        adds: true,
      }).state;
      expect(held.sentence).toBe(building.sentence);
      expect(held.clickAdd).toBeNull();
      expect(held.hold?.held.face).toBe(4);
    });

    it('takes a face on the folded pane too', () => {
      const on = dispatch(armed(withPin().state), {
        type: 'face_hovered',
        face: 6,
        origin: 'folded',
      }).state;
      const held = dispatch(on, { type: 'face_picked', face: 6, origin: 'folded' }).state;
      expect(held.hold?.held).toEqual({ face: 6, spot: spot(6) });
      expect(held.view).toMatchObject({ side: 'front', turnDeg: 75 });
    });

    it('leaves a face picked from the builder’s menus to the sentence', () => {
      const on = armed(withPin().state);
      const menu = dispatch(on, { type: 'face_picked', face: 2, origin: 'menu' }).state;
      expect(menu.sentence.subject).toBe(2);
      expect(menu.hold?.held.face).toBe(0);
      expect(menu.hold?.armed).toBe(true);
    });

    it('holds nothing on a face with no pose, or while a change is in flight; the pin stays pressed', () => {
      const on = armed(withPin().state);
      expect(dispatch(on, { type: 'face_picked', face: 5, origin: 'pattern' }).state).toBe(on);
      const stepping = armed(dispatch(withPin().state, { type: 'step', direction: 'next' }).state);
      expect(canTravel(stepping)).toBe(false);
      const ignored = dispatch(stepping, { type: 'face_picked', face: 1, origin: 'pattern' }).state;
      expect(ignored.hold).toMatchObject({ armed: true, held: { face: 0 } });
    });

    it('of the face held already, at its pose, only lets the pin go', () => {
      const once = dispatch(armed(withPin().state), {
        type: 'face_picked',
        face: 2,
        origin: 'pattern',
      }).state;
      const again = dispatch(armed(once), { type: 'face_picked', face: 2, origin: 'pattern' });
      expect(again.state.hold?.armed).toBe(false);
      expect(again.state.history).toBe(once.history);
      expect(again.effects).toEqual([]);
    });

    it('starts the pose over even on the face held already, turned since', () => {
      const turned = play(
        withPin().state,
        { type: 'turned', direction: 'right' },
        { type: 'turned', direction: 'right' }
      ).state;
      expect(turned.view.turnDeg).toBe(60);
      const held = dispatch(armed(turned), {
        type: 'face_picked',
        face: 0,
        origin: 'pattern',
      }).state;
      expect(held.view.turnDeg).toBe(30);
      expect(held.hold?.held).toEqual({ face: 0, spot: spot(0) });
      expect(listControls(held).undo).toBe(true);
    });
  });

  it('does nothing on empty paper while pressed: the sentence stays', () => {
    const building = picked(withPin().state, 0, 2).state;
    const on = armed(building);
    expect(dispatch(on, { type: 'ground_clicked' }).state).toBe(on);
  });

  it('leaves Escape’s Clear as it is: the sentence clears, the pin stays pressed', () => {
    const on = armed(picked(withPin().state, 0, 2).state);
    const cleared = dispatch(on, { type: 'sentence_cleared' }).state;
    expect(cleared.sentence.subject).toBeNull();
    expect(cleared.hold?.armed).toBe(true);
  });

  it('undo puts back the face held before and the pose the pick started over; redo holds it again', () => {
    const start = play(withPin().state, { type: 'turned', direction: 'left' }).state;
    const held = dispatch(armed(start), { type: 'face_picked', face: 3, origin: 'pattern' }).state;
    expect(held.view).toMatchObject({
      side: 'back',
      turnDeg: turnSeenFrom(180 + 30, 'back', 'front'),
    });

    const undone = dispatch(held, { type: 'undo' });
    expect(undone.state.hold?.held).toEqual({ face: 0, spot: null });
    expect(undone.state.view).toEqual(start.view);
    expect(effectsOf(undone.effects, 'commit')).toEqual([]);
    expect(undone.effects.map((effect) => effect.type)).toEqual(['solutions_position']);

    const redone = dispatch(undone.state, { type: 'redo' });
    expect(redone.state.hold?.held).toEqual({ face: 3, spot: spot(3) });
    expect(redone.state.view).toEqual(held.view);
    expect(listControls(redone.state).redo).toBe(false);
  });

  it('takes its place among the other undo steps', () => {
    const building = dispatch(withPin().state, {
      type: 'face_picked',
      face: 0,
      origin: 'pattern',
    }).state;
    const held = dispatch(armed(building), {
      type: 'face_picked',
      face: 2,
      origin: 'pattern',
    }).state;
    const first = dispatch(held, { type: 'undo' }).state;
    expect(first.hold?.held.face).toBe(0);
    expect(first.sentence.subject).toBe(0);
    const second = dispatch(first, { type: 'undo' }).state;
    expect(second.sentence.subject).toBeNull();
  });

  it('lets go when the engine is lost', () => {
    const on = armed(withPin().state);
    const lost = dispatch(on, { type: 'engine_lost' }).state;
    expect(lost.hold?.armed).toBe(false);
    expect(holdControls(lost)).toEqual({ armed: false, enabled: false });
  });

  describe('Apply', () => {
    const applied = (state: LayerOrderDialogState) =>
      dispatch(state, { type: 'apply', at: 5_000 }).effects;

    it('after a pick, writes even with no constraint changed, handing on the face and the turn in its fold’s terms (decision 8)', () => {
      const held = dispatch(armed(withPin().state), {
        type: 'face_picked',
        face: 1,
        origin: 'pattern',
      }).state;
      const move = { face: 1, spot: spot(1), sideChanged: true, turnDeg: 30 };
      expect(heldMoveOf(held)).toEqual(move);
      const effects = applied(held);
      expect(lastOf(effects, 'apply')).toEqual({
        type: 'apply',
        result: { kind: 'changed', constraints: [], keepCarried: [], held: move },
        turnDeg: 30,
        side: null,
      });
      expect(lastOf(effects, 'track').fact).toMatchObject({
        event: 'layer order dialog closed',
        properties: { outcome: 'applied', rotated: false },
      });
    });

    it('after a pick and a turn, hands the turn on as the new fold turns: Right is clockwise as the pane shows it', () => {
      const held = dispatch(armed(withPin().state), {
        type: 'face_picked',
        face: 1,
        origin: 'pattern',
      }).state;
      const right = dispatch(held, { type: 'turned', direction: 'right' }).state;
      expect(lastOf(applied(right), 'apply').turnDeg).toBe(45);
      expect(lastOf(applied(right), 'apply').result).toMatchObject({ held: { turnDeg: 45 } });
      const left = play(
        held,
        { type: 'turned', direction: 'left' },
        { type: 'turned', direction: 'left' }
      ).state;
      expect(lastOf(applied(left), 'apply').turnDeg).toBe(0);
      expect(lastOf(applied(left), 'track').fact).toMatchObject({ properties: { rotated: true } });
      // Turned over since: Right as the pane shows the paper from there is the other way in the new fold's.
      const over = dispatch(held, { type: 'side_set', side: 'front' }).state;
      expect(seenSide(over)).toBe('back');
      expect(
        lastOf(applied(dispatch(over, { type: 'turned', direction: 'right' }).state), 'apply')
          .turnDeg
      ).toBe(15);
    });

    it('after a pick and Side, hands on the side the pane shows in the new fold’s terms, and none from its rest side', () => {
      const held = dispatch(armed(withPin().state), {
        type: 'face_picked',
        face: 1,
        origin: 'pattern',
      }).state;
      // Picked, the pane shows the new fold from the side it rests on.
      expect(lastOf(applied(held), 'apply').side).toBeNull();
      const over = dispatch(held, { type: 'side_set', side: 'front' }).state;
      expect(seenSide(over)).toBe('back');
      expect(lastOf(applied(over), 'apply')).toMatchObject({
        result: { kind: 'changed', held: { face: 1, sideChanged: true, turnDeg: 30 } },
        side: 'back',
      });
      const backOver = dispatch(over, { type: 'side_set', side: 'back' }).state;
      expect(lastOf(applied(backOver), 'apply').side).toBeNull();
      // A fold that rests on its back hears of its front.
      const fromFront = dispatch(
        dispatch(armed(withPin(BACK_PIN).state), {
          type: 'face_picked',
          face: 1,
          origin: 'pattern',
        }).state,
        { type: 'side_set', side: 'back' }
      ).state;
      expect(seenSide(fromFront)).toBe('front');
      expect(lastOf(applied(fromFront), 'apply').side).toBe('front');
    });

    it('on the same side of the paper, says so', () => {
      const held = dispatch(armed(withPin().state), {
        type: 'face_picked',
        face: 4,
        origin: 'folded',
      }).state;
      expect(lastOf(applied(held), 'apply').result).toMatchObject({
        held: { face: 4, sideChanged: false },
      });
    });

    it('after undoing the pick, hands on no face, and an untouched Apply writes nothing (D16)', () => {
      const held = dispatch(armed(withPin().state), {
        type: 'face_picked',
        face: 1,
        origin: 'pattern',
      }).state;
      const undone = dispatch(held, { type: 'undo' }).state;
      expect(heldMoveOf(undone)).toBeNull();
      expect(lastOf(applied(undone), 'apply')).toEqual({
        type: 'apply',
        result: { kind: 'no_change' },
        turnDeg: null,
        side: null,
      });
    });

    it('with no pin, is as it was', () => {
      const { state } = opened(openFactsOf({ holds: HOLDS }));
      expect(lastOf(applied(state), 'apply')).toEqual({
        type: 'apply',
        result: { kind: 'no_change' },
        turnDeg: null,
        side: null,
      });
    });
  });
});

describe('a host that shows a fold held anew from its back (`LayerOrderHeld.restSide`, P1)', () => {
  /** Fold's pin on a sequence that starts from the back: shown from the back at 30°, and so is a fold it holds anew. */
  const backPinned = () => opened(openFactsOf({ holds: HOLDS }), BACK_PIN).state;
  const pick = (state: LayerOrderDialogState, face: number) =>
    dispatch(armed(state), { type: 'face_picked', face, origin: 'pattern' }).state;
  const applied = (state: LayerOrderDialogState) =>
    dispatch(state, { type: 'apply', at: 5_000 }).effects;

  it('opens on its own look, which is how a pick of the face it holds would pose it', () => {
    const state = backPinned();
    expect(state.view).toMatchObject({ side: 'back', turnDeg: 30 });
    expect(seenSide(state)).toBe('back');
  });

  it('a pick shows the face from its back at the rest turn: Side reads Back, and Apply hands back the rest turn', () => {
    // Face 1 shows its front from the session's back: its back is the session's front, turned the other way.
    const held = pick(backPinned(), 1);
    expect(held.hold?.held).toEqual({ face: 1, spot: spot(1) });
    expect(held.view).toMatchObject({ side: 'front', turnDeg: 60 });
    expect(paneTurnDeg(held.view.turnDeg, held.hostTurn.side, held.view.side)).toBe(300);
    expect(seenSide(held)).toBe('back');
    expect(heldTurnDeg(held)).toBe(30);
    const move = { face: 1, spot: spot(1), sideChanged: true, turnDeg: 30 };
    expect(heldMoveOf(held)).toEqual(move);
    const effects = applied(held);
    expect(lastOf(effects, 'apply')).toEqual({
      type: 'apply',
      result: { kind: 'changed', constraints: [], keepCarried: [], held: move },
      turnDeg: 30,
      side: null,
    });
    expect(lastOf(effects, 'track').fact).toMatchObject({
      properties: { outcome: 'applied', rotated: false },
    });

    // Face 2 shows its front from the session's front: its back is the session's back.
    const same = pick(backPinned(), 2);
    expect(same.view).toMatchObject({ side: 'back', turnDeg: 120 });
    expect(seenSide(same)).toBe('back');
    expect(heldMoveOf(same)).toEqual({ face: 2, spot: spot(2), sideChanged: false, turnDeg: 30 });
  });

  it('previews the face pointed at from its back', () => {
    const pointing = dispatch(armed(backPinned()), {
      type: 'face_hovered',
      face: 1,
      origin: 'pattern',
    }).state;
    expect(holdView(pointing)).toMatchObject({ side: 'front', turnDeg: 60, turnedOver: true });
    expect(pointing.view).toMatchObject({ side: 'back', turnDeg: 30 });
  });

  it('Rotate after the pick turns as the pane shows the face’s back: Right is clockwise from there', () => {
    const held = pick(backPinned(), 1);
    const right = dispatch(held, { type: 'turned', direction: 'right' }).state;
    expect(heldTurnDeg(right)).toBe(45);
    expect(lastOf(applied(right), 'apply')).toMatchObject({
      turnDeg: 45,
      result: { held: { turnDeg: 45 } },
    });
    expect(lastOf(applied(right), 'track').fact).toMatchObject({ properties: { rotated: true } });
    const left = play(
      held,
      { type: 'turned', direction: 'left' },
      { type: 'turned', direction: 'left' }
    ).state;
    expect(lastOf(applied(left), 'apply').turnDeg).toBe(0);
  });

  it('Side, then Rotate: from the face’s front, Right is the other way in its back’s terms', () => {
    const held = pick(backPinned(), 1);
    // Face 1 shows its front from the session's back, so the Side control's Front is the session's back.
    const fromFront = dispatch(held, { type: 'side_set', side: 'back' }).state;
    expect(seenSide(fromFront)).toBe('front');
    // Turned over, nothing turned: the hold's turn is the rest turn still.
    expect(heldTurnDeg(fromFront)).toBe(30);
    const right = dispatch(fromFront, { type: 'turned', direction: 'right' }).state;
    expect(lastOf(applied(right), 'apply').turnDeg).toBe(15);
  });

  it('a pick of the face held already, at its pose, only lets the pin go', () => {
    // Held by the spot a pick of face 0 holds, on the host's own look, which is that pick's pose: nothing to do.
    const bySpot = { ...BACK_PIN, hold: { ...BACK_PIN.hold!, spot: spot(0) } };
    const start = armed(opened(openFactsOf({ holds: HOLDS }), bySpot).state);
    const again = dispatch(start, { type: 'face_picked', face: 0, origin: 'pattern' });
    expect(again.state.hold).toMatchObject({ armed: false, held: { face: 0, spot: spot(0) } });
    expect(again.state.history).toBe(start.history);
    expect(again.effects).toEqual([]);

    const once = pick(backPinned(), 2);
    const twice = dispatch(armed(once), { type: 'face_picked', face: 2, origin: 'pattern' });
    expect(twice.state.hold?.armed).toBe(false);
    expect(twice.state.history).toBe(once.history);
    expect(twice.effects).toEqual([]);
  });

  it('undo puts the face and the look back; redo shows the face from its back again', () => {
    const held = pick(backPinned(), 3);
    const undone = dispatch(held, { type: 'undo' }).state;
    expect(undone.hold?.held).toEqual({ face: 0, spot: null });
    expect(undone.view).toEqual(backPinned().view);
    const redone = dispatch(undone, { type: 'redo' }).state;
    expect(redone.view).toEqual(held.view);
    expect(seenSide(redone)).toBe('back');
  });
});

describe('a pin the host asks for pressed (`LayerOrderHeld.armed`, P2)', () => {
  const ARMED: Partial<LayerOrderDialogInit> = { ...PIN, hold: { ...PIN.hold!, armed: true } };

  it('presses as soon as the session is open with poses, asking nothing more of the hook and adding no undo step', () => {
    const start = initLayerOrderDialog({ ...INIT, ...ARMED });
    // Nothing to pick before the session opens: let go, and not yet on offer.
    expect(start.state.hold).toMatchObject({ armed: false, armOnOpen: true });
    expect(holdControls(start.state)).toEqual({ armed: false, enabled: false });

    const open = opened(openFactsOf({ holds: HOLDS }), ARMED);
    expect(holdControls(open.state)).toEqual({ armed: true, enabled: true });
    expect(open.state.hold?.armOnOpen).toBe(false);
    expect(open.state.history.past).toEqual([]);
    expect(listControls(open.state).undo).toBe(false);
    // The open's effects are those of an open with the pin let go.
    expect(open.effects).toEqual(withPin().effects);

    // A real press: the next face picked is held, as one undo step.
    const held = dispatch(open.state, { type: 'face_picked', face: 2, origin: 'pattern' }).state;
    expect(held.hold).toMatchObject({ armed: false, held: { face: 2, spot: spot(2) } });
    expect(listControls(held).undo).toBe(true);
  });

  it('presses once: let go, it stays let go when the session opens again', () => {
    const open = opened(openFactsOf({ holds: HOLDS }), ARMED).state;
    const letGo = dispatch(open, { type: 'hold_armed', on: false }).state;
    expect(letGo.hold?.armed).toBe(false);
    const lost = dispatch(letGo, { type: 'engine_lost' }).state;
    const retried = play(lost, { type: 'retry_open' });
    const reopened = play(retried, {
      type: 'opened',
      request: lastOf(retried.effects, 'open').request,
      facts: openFactsOf({ holds: HOLDS }),
    }).state;
    expect(reopened.phase.kind).toBe('open');
    expect(reopened.hold?.armed).toBe(false);
  });

  it('stays let go while the session gives no poses, and presses once an open can offer the pin', () => {
    const bare = opened(openFactsOf(), ARMED).state;
    expect(holdControls(bare)).toEqual({ armed: false, enabled: false });
    expect(bare.hold?.armOnOpen).toBe(true);
    const lost = dispatch(bare, { type: 'engine_lost' }).state;
    const retried = play(lost, { type: 'retry_open' });
    const posed = play(retried, {
      type: 'opened',
      request: lastOf(retried.effects, 'open').request,
      facts: openFactsOf({ holds: HOLDS }),
    }).state;
    expect(holdControls(posed)).toEqual({ armed: true, enabled: true });
  });

  it('opens let go for a host that does not ask', () => {
    expect(withPin().state.hold).toMatchObject({ armed: false, armOnOpen: false });
    expect(holdControls(withPin().state)).toEqual({ armed: false, enabled: true });
  });
});

describe('an open or a restore answered after a pick, which empties the history', () => {
  /** A record whose restore ran out of time: Keep trying restores it again on the open session. */
  const RAN_OUT = openFactsOf({
    holds: HOLDS,
    restore: {
      outcome: { kind: 'timed_out', limit: 'deadline', nodes: 100 },
      carried: [carried({ index: 0, subject: 2, object: 0, constraint: [2, 0, 1] })],
    },
  });
  const RESTORED = openFactsOf({
    holds: HOLDS,
    constraints: [[2, 0, 1]],
    restore: { outcome: { kind: 'applied' }, carried: [] },
  });
  const applied = (state: LayerOrderDialogState) =>
    lastOf(dispatch(state, { type: 'apply', at: 5_000 }).effects, 'apply');

  it('Keep trying puts the hold back on the face the dialog opened holding, at the host’s look; the pin stays pressed', () => {
    const start = opened(RAN_OUT, { ...PIN, hasRecord: true }).state;
    expect(start.settle.kind).toBe('timed_out');
    const held = dispatch(armed(start), { type: 'face_picked', face: 1, origin: 'pattern' }).state;
    expect(held.hold?.held).toEqual({ face: 1, spot: spot(1) });
    expect(held.view).toMatchObject({ side: 'back', turnDeg: 240 });
    // Pressed again before Keep trying: the restore's answer leaves it pressed.
    const again = dispatch(armed(held), { type: 'keep_trying' });
    const restored = dispatch(again.state, {
      type: 'opened',
      request: lastOf(again.effects, 'open').request,
      facts: RESTORED,
    });
    const { state } = restored;
    expect(state.rows.committed.map((row) => row.constraint)).toEqual([[2, 0, 1]]);
    expect(listControls(state).undo).toBe(false);
    expect(state.hold).toMatchObject({ armed: true, preview: null, held: { face: 0, spot: null } });
    expect(state.view).toEqual(start.view);
    expect(seenSide(state)).toBe('front');
    // The stepper starts again on the host's side, and Apply hands on no face.
    expect(lastOf(restored.effects, 'solutions_restart').by).toEqual(currentStepBy(start));
    expect(heldMoveOf(state)).toBeNull();
    expect(applied(state)).toEqual({
      type: 'apply',
      result: { kind: 'no_change' },
      turnDeg: null,
      side: null,
    });
  });

  it('Try again after a lost engine puts it back too: an untouched Apply writes nothing (D16)', () => {
    const start = withPin().state;
    const held = dispatch(armed(start), { type: 'face_picked', face: 3, origin: 'pattern' }).state;
    expect(heldMoveOf(held)).not.toBeNull();
    const lost = dispatch(held, { type: 'engine_lost' }).state;
    const retried = play(lost, { type: 'retry_open' });
    const reopened = play(retried, {
      type: 'opened',
      request: lastOf(retried.effects, 'open').request,
      facts: openFactsOf({ holds: HOLDS }),
    }).state;
    expect(reopened.hold).toMatchObject({ armed: false, held: { face: 0, spot: null } });
    expect(reopened.view).toEqual(start.view);
    expect(applied(reopened)).toEqual({
      type: 'apply',
      result: { kind: 'no_change' },
      turnDeg: null,
      side: null,
    });
  });
});

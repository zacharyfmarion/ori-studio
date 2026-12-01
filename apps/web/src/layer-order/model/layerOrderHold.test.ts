/**
 * The Hold still pin in the inspector model (`implementation-plans/hold-still-face.md`,
 * D2–D5, build decisions 8 and 13): pressing it, the preview, a pick, its
 * undo and redo, and what Apply hands back. On the model fixture's seven
 * faces, with a pose for each but face 5, as the open's facts would give them.
 */
import { describe, expect, it } from 'vitest';
import { heldFaceChangedFact } from './layerOrderAnalytics';
import type { LayerHoldPose, LayerHoldPoses, LayerSide } from './layerOrderEngineFacts';
import {
  heldMoveOf,
  heldTurnDeg,
  heldViewOf,
  holdControls,
  holdView,
  seenSide,
  turnSeenFrom,
} from './layerOrderHold';
import {
  INIT,
  dispatch,
  effectsOf,
  lastOf,
  openFactsOf,
  opened,
  picked,
  play,
  type Played,
} from './layerOrderModel.fixtures';
import { canTravel, initLayerOrderDialog } from './layerOrderReducer';
import { listControls } from './layerOrderSelectors';
import type { LayerOrderDialogInit, LayerOrderDialogState } from './layerOrderState';

const spot = (face: number) => ({ x: face + 0.5, y: 0.5 });

/** Each face's pose as the open worked it out: faces 0, 2, 4, 6 show their front from the front; 5 has no ring. */
const HOLDS: LayerHoldPoses = [
  { side: 'front', paneTurnDeg: 0, spot: spot(0) },
  { side: 'back', paneTurnDeg: 90, spot: spot(1) },
  { side: 'front', paneTurnDeg: 270, spot: spot(2) },
  { side: 'back', paneTurnDeg: 180, spot: spot(3) },
  { side: 'front', paneTurnDeg: 0, spot: spot(4) },
  null,
  { side: 'front', paneTurnDeg: 45, spot: spot(6) },
];

/** An Edit figure whose canvas camera is turned 30°: its look's turn, and the rest turn of a fold it holds anew. */
const PIN: Partial<LayerOrderDialogInit> = { hold: { face: 0, spot: null, restTurnDeg: 30 }, side: 'front', turnDeg: 30 };

function withPin(init: Partial<LayerOrderDialogInit> = {}): Played {
  return opened(openFactsOf({ holds: HOLDS }), { ...PIN, ...init });
}

const armed = (state: LayerOrderDialogState) => dispatch(state, { type: 'hold_armed', on: true }).state;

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

  it.each(SIDES.flatMap((hostSide) => POSES.map((pose) => ({ hostSide, pose }))))(
    'a pick’s view hands back the rest turn in the new fold’s terms: host from the $hostSide, a pose from the $pose.side',
    ({ hostSide, pose }) => {
      const base = withPin({ side: hostSide }).state;
      for (const rest of [0, 30, 350]) {
        const view = heldViewOf(pose, hostSide, rest);
        expect(view.side).toBe(pose.side);
        const held: LayerOrderDialogState = {
          ...base,
          view: { ...base.view, ...view },
          hold: { ...base.hold!, held: { face: 1, spot: spot(1) } },
          figure: { ...base.figure!, holds: [null, pose] },
        };
        expect(heldTurnDeg(held)).toBeCloseTo(rest, 9);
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
    expect(dispatch(back, { type: 'face_hovered', face: 5, origin: 'pattern' }).state.hold?.preview).toBeNull();
    expect(dispatch(back, { type: 'face_hovered', face: null, origin: 'pattern' }).state.hold?.preview).toBeNull();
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
      expect(state.hold).toMatchObject({ armed: false, preview: null, held: { face: 1, spot: spot(1) } });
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
      const held = dispatch(armed(building), { type: 'face_picked', face: 4, origin: 'pattern', adds: true }).state;
      expect(held.sentence).toBe(building.sentence);
      expect(held.clickAdd).toBeNull();
      expect(held.hold?.held.face).toBe(4);
    });

    it('takes a face on the folded pane too', () => {
      const on = dispatch(armed(withPin().state), { type: 'face_hovered', face: 6, origin: 'folded' }).state;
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
      const once = dispatch(armed(withPin().state), { type: 'face_picked', face: 2, origin: 'pattern' }).state;
      const again = dispatch(armed(once), { type: 'face_picked', face: 2, origin: 'pattern' });
      expect(again.state.hold?.armed).toBe(false);
      expect(again.state.history).toBe(once.history);
      expect(again.effects).toEqual([]);
    });

    it('starts the pose over even on the face held already, turned since', () => {
      const turned = play(withPin().state, { type: 'turned', direction: 'right' }, { type: 'turned', direction: 'right' }).state;
      expect(turned.view.turnDeg).toBe(60);
      const held = dispatch(armed(turned), { type: 'face_picked', face: 0, origin: 'pattern' }).state;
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
    expect(held.view).toMatchObject({ side: 'back', turnDeg: turnSeenFrom(180 + 30, 'back', 'front') });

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
    const building = dispatch(withPin().state, { type: 'face_picked', face: 0, origin: 'pattern' }).state;
    const held = dispatch(armed(building), { type: 'face_picked', face: 2, origin: 'pattern' }).state;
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
    const applied = (state: LayerOrderDialogState) => dispatch(state, { type: 'apply', at: 5_000 }).effects;

    it('after a pick, writes even with no constraint changed, handing on the face and the turn in its fold’s terms (decision 8)', () => {
      const held = dispatch(armed(withPin().state), { type: 'face_picked', face: 1, origin: 'pattern' }).state;
      expect(heldMoveOf(held)).toEqual({ face: 1, spot: spot(1), sideChanged: true });
      const effects = applied(held);
      expect(lastOf(effects, 'apply')).toEqual({
        type: 'apply',
        result: { kind: 'changed', constraints: [], keepCarried: [], held: { face: 1, spot: spot(1), sideChanged: true } },
        turnDeg: 30,
      });
      expect(lastOf(effects, 'track').fact).toMatchObject({
        event: 'layer order dialog closed',
        properties: { outcome: 'applied', rotated: false },
      });
    });

    it('after a pick and a turn, hands the turn on as the new fold turns: Right is clockwise as the pane shows it', () => {
      const held = dispatch(armed(withPin().state), { type: 'face_picked', face: 1, origin: 'pattern' }).state;
      const right = dispatch(held, { type: 'turned', direction: 'right' }).state;
      expect(lastOf(applied(right), 'apply').turnDeg).toBe(45);
      const left = play(held, { type: 'turned', direction: 'left' }, { type: 'turned', direction: 'left' }).state;
      expect(lastOf(applied(left), 'apply').turnDeg).toBe(0);
      expect(lastOf(applied(left), 'track').fact).toMatchObject({ properties: { rotated: true } });
      // Turned over since: Right as the pane shows the paper from there is the other way in the new fold's.
      const over = dispatch(held, { type: 'side_set', side: 'front' }).state;
      expect(seenSide(over)).toBe('back');
      expect(lastOf(applied(dispatch(over, { type: 'turned', direction: 'right' }).state), 'apply').turnDeg).toBe(15);
    });

    it('on the same side of the paper, says so', () => {
      const held = dispatch(armed(withPin().state), { type: 'face_picked', face: 4, origin: 'folded' }).state;
      expect(lastOf(applied(held), 'apply').result).toMatchObject({ held: { face: 4, sideChanged: false } });
    });

    it('after undoing the pick, hands on no face, and an untouched Apply writes nothing (D16)', () => {
      const held = dispatch(armed(withPin().state), { type: 'face_picked', face: 1, origin: 'pattern' }).state;
      const undone = dispatch(held, { type: 'undo' }).state;
      expect(heldMoveOf(undone)).toBeNull();
      expect(lastOf(applied(undone), 'apply')).toEqual({ type: 'apply', result: { kind: 'no_change' }, turnDeg: null });
    });

    it('with no pin, is as it was', () => {
      const { state } = opened(openFactsOf({ holds: HOLDS }));
      expect(lastOf(applied(state), 'apply')).toEqual({ type: 'apply', result: { kind: 'no_change' }, turnDeg: null });
    });
  });
});

describe('the held face’s analytics fact (decision 13)', () => {
  it('says which Edit host’s dialog moved the hold, and whether the side changed; nothing for another host', () => {
    expect(heldFaceChangedFact('edit_figure', true)).toEqual({
      event: 'held face changed',
      properties: { via: 'dialog_edit_figure', side_changed: true },
    });
    expect(heldFaceChangedFact('edit_pattern', false)).toEqual({
      event: 'held face changed',
      properties: { via: 'dialog_edit_pattern', side_changed: false },
    });
    expect(heldFaceChangedFact('diagram_step', true)).toBeNull();
    expect(heldFaceChangedFact(null, true)).toBeNull();
  });
});

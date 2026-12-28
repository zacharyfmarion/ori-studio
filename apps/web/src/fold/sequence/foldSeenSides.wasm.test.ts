import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { FoldPlainOp } from '../document/foldSequenceDocument';
import { flatSceneOf } from '../engine/foldEngineWire';
import {
  available,
  engine,
  landed,
  RAISE,
  raised,
  SQUARE,
  STANDING_POINT,
  TABLE_POINT,
} from '../canvas/placed/foldPlacedPicks.fixtures';
import { applyMat3, foldHomeRotation } from '../canvas/placed/foldPlacedCamera';
import { foldStepSentence } from '../stepSentence';
import { operationBadge } from '../stepWords';
import {
  flatSeenSide,
  FOLD_TOP_EYE,
  FOLD_TURN_EYE,
  foldCardEye,
  foldDefaultEye,
  foldPlacedSides,
  placedSeenSide,
} from './foldSeenSides';
import { foldSentenceStepOf } from './foldSentenceStep';
import { foldStateFrame } from './foldStateFrame';

const t = i18n.t.bind(i18n);

describe.skipIf(!available)('the side of the paper a step’s picture shows (plan §4, D4)', () => {
  it('reads a 3D state’s faces at its default view: the half on the table and the standing half both show their fronts', async () => {
    const { scene } = await raised();
    const sides = foldPlacedSides(scene)!;
    expect(sides.faces.length).toBeGreaterThanOrEqual(2);
    expect(placedSeenSide(sides, TABLE_POINT)).toBe('front');
    // The standing half's front faces −x, toward the table half, where the default view's eye leans.
    expect(placedSeenSide(sides, STANDING_POINT)).toBe('front');
    // Off the paper, nothing.
    expect(placedSeenSide(sides, [2, 2])).toBeNull();
  });

  it('reads a card at its own eye (L20): a face its default view sees one way, the turn view and the view from above the other', async () => {
    // Raised a little past standing, the half's front leans back over the table half: turned away from
    // the turn view's eye, in front and 50° up, and from above, still toward the default view's, which
    // leans over the table half.
    const { scene } = await raised([], { ...RAISE, angle: 105 });
    const atDefault = foldPlacedSides(scene)!;
    const atTurnView = foldPlacedSides(scene, FOLD_TURN_EYE)!;
    const fromAbove = foldPlacedSides(scene, FOLD_TOP_EYE)!;
    expect(placedSeenSide(atDefault, TABLE_POINT)).toBe('front');
    expect(placedSeenSide(atTurnView, TABLE_POINT)).toBe('front');
    expect(placedSeenSide(fromAbove, TABLE_POINT)).toBe('front');
    expect(placedSeenSide(atDefault, STANDING_POINT)).toBe('front');
    expect(placedSeenSide(atTurnView, STANDING_POINT)).toBe('back');
    expect(placedSeenSide(fromAbove, STANDING_POINT)).toBe('back');
    // So a Valley stored on that half's front says Valley at the default view, and Mountain at the turn view.
    const onIt: FoldPlainOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.5, 0.5],
          [1, 0.5],
        ],
      },
      moving: [0.75, 0.75],
      seed: { scope: 'all' },
      angle: 90,
      on: STANDING_POINT,
    };
    const none = { parent: null, child: null, report: null };
    expect(foldSentenceStepOf(onIt, { ...none, placedParent: atDefault })).toMatchObject({
      direction: 'valley',
    });
    expect(foldSentenceStepOf(onIt, { ...none, placedParent: atTurnView })).toMatchObject({
      direction: 'mountain',
    });
  });

  it('gives where a 3D state’s default view looks from in the model frame, seeing what its sides say; a flat state, nothing', async () => {
    const { scene } = await raised();
    const eye = foldDefaultEye(scene)!;
    expect(Math.hypot(...eye)).toBeCloseTo(1, 12);
    // Above the table, and on the −x side of the standing half, whose front faces −x: both fronts in view.
    expect(eye[2]).toBeGreaterThan(0);
    expect(eye[0]).toBeLessThan(0);
    const e = await engine();
    expect(foldDefaultEye(e.calls.scene(landed(e.calls.sheet(SQUARE)).state))).toBeNull();
  });

  it('looks from the turn view for a state a 3D turn landed (L28), at the card’s eye, where its sides are read', async () => {
    const { scene } = await raised([], { ...RAISE, angle: 105 });
    const eye = foldDefaultEye(scene, true)!;
    expect(Math.hypot(...eye)).toBeCloseTo(1, 12);
    // In the model frame: the turn view's eye, from the front and 50° up, taken back through the home.
    const seen = applyMat3(foldHomeRotation(scene.view), eye);
    expect(seen).toEqual(FOLD_TURN_EYE.map((v) => expect.closeTo(v, 12)));
    expect(FOLD_TURN_EYE).toEqual([
      expect.closeTo(0, 12),
      expect.closeTo(-Math.cos((50 * Math.PI) / 180), 12),
      expect.closeTo(Math.sin((50 * Math.PI) / 180), 12),
    ]);
    // The turn view is not the default view's eye on this state, which leans over the table half.
    const atDefault = foldDefaultEye(scene)!;
    expect(
      Math.hypot(eye[0] - atDefault[0], eye[1] - atDefault[1], eye[2] - atDefault[2])
    ).toBeGreaterThan(0.1);
    // The card's eye: the turn view's (`foldCardEye`), so its letters are read as its picture shows.
    expect(foldCardEye(true)).toBe(FOLD_TURN_EYE);
    expect(foldCardEye(false)).toBeUndefined();
    expect(placedSeenSide(foldPlacedSides(scene, foldCardEye(true))!, STANDING_POINT)).toBe('back');
  });

  it('says a Valley raised from a turned-over sheet as the Valley the folder saw, though it is stored as a Mountain from the front', async () => {
    const e = await engine();
    const sheet = landed(e.calls.sheet(SQUARE)).state;
    const turned = landed(e.calls.step(sheet, { kind: 'turn', axis: 'vertical' })).state;
    const frame = foldStateFrame(flatSceneOf(e.calls.scene(turned))!);
    // The sheet turned over shows its back everywhere.
    expect(flatSeenSide(frame, [0.75, 0.5])).toBe('back');
    // Seen from the back, a valley is a mountain on the paper's front (D4), and the engine folds it so.
    const raise: FoldPlainOp = {
      kind: 'mountain',
      line: {
        via: 'free',
        through: [
          [0.5, 0],
          [0.5, 1],
        ],
      },
      moving: [0.75, 0.5],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle: 90,
      on: [0.75, 0.5],
    };
    landed(e.calls.step(turned, raise));
    const words = foldSentenceStepOf(raise, { parent: frame, child: null, report: null });
    expect(words).toMatchObject({
      op: 'fold',
      direction: 'valley',
      angle: { change: 'partial', degrees: 90 },
    });
    expect(operationBadge(t, words)).toBe('Valley 90°');
    expect(foldStepSentence(t, words)).toBe(
      'Valley fold along the line drawn, through all layers. Stop at 90°.'
    );
  });
});

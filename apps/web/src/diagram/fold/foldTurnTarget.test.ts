import { describe, expect, it } from 'vitest';
import { foldTurn3dAsSaid, type FoldRotate3dOp } from '../../fold/document/foldSequenceDocument';
import i18n from '../../i18n';
import { foldSentenceStepOf } from '../../fold/sequence/foldSentenceStep';
import { foldStepSentence } from '../../fold/stepSentence';
import { turn3dSentence } from '../../fold/stepSentenceTurn3d';
import { operationBadge, operationLabel } from '../../fold/stepWords';
import { foldTurnTarget, picturesItsTurn } from './foldTurnTarget';

/**
 * A 3D turn is read as a 2D turn once, at the precision its words say angles
 * (`foldTurn3dKind`, `implementation-plans/fold-3d-hold-still.md` section 8),
 * so its sentence, its label and badge and its Diagram card never disagree.
 */
const t = i18n.t.bind(i18n);

/**
 * A step's turn, in the table's angles (section 15). The turns below were
 * stage 1–4's, re-expressed by section 15's rule, so each turns the model as
 * it did and keeps its reading; the one turn said in parts says them anew.
 */
const turn3d = (frontBack: number, leftRight: number, spin: number): FoldRotate3dOp => ({
  kind: 'rotate-3d',
  turn: { frontBack, leftRight, spin },
});

/** Every way one 3D turn step is shown: in words on a strip card and the Step pane, and as a Diagram card. */
function shownAs(op: FoldRotate3dOp) {
  const step = foldSentenceStepOf(op, { parent: null, child: null, report: null });
  const card = foldTurnTarget('s1', op);
  return {
    read: step.op,
    sentence: foldStepSentence(t, step),
    turnSentence: turn3dSentence(t, op.turn),
    label: operationLabel(t, step),
    badge: operationBadge(t, step),
    card: card.kind,
    pictured: picturesItsTurn({ id: 's1', parent: null, op }),
  };
}

describe('a 3D turn within a hundredth of a degree of a 2D turn', () => {
  it.each([
    [turn3d(179.999, 0, -0.001), 'Turn over, top to bottom', 'Turn over'],
    [turn3d(0.002, -179.996, 0), 'Turn over, side to side', 'Turn over'],
    [turn3d(0.003, 0, -90.004), 'Rotate 1/4 turn clockwise', 'Rotate'],
    [turn3d(0.002, 0.003464, 29.999), 'Rotate 30° counterclockwise', 'Rotate'],
  ])('is that turn on every surface: %j', (op, name, badge) => {
    expect(shownAs(op)).toEqual({
      read: 'turn',
      sentence: `${name}.`,
      turnSentence: `${name}.`,
      label: name,
      badge,
      card: 'turn',
      pictured: false,
    });
  });

  it('draws as the turn its words name', () => {
    expect(foldTurnTarget('s1', turn3d(0.003, 0, -90.004))).toEqual({
      kind: 'turn',
      turn: { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } },
    });
    expect(foldTurnTarget('s1', turn3d(0.002, -179.996, 0))).toEqual({
      kind: 'turn',
      turn: { kind: 'turn-over', axis: 'vertical' },
    });
  });
});

describe('a 3D turn that is no 2D turn', () => {
  it('is itself on every surface, a picture of the state it leaves on its Diagram card', () => {
    expect(shownAs(turn3d(0.02, 179.99, 0))).toEqual({
      read: 'turn-3d',
      sentence: 'Rotate: tilt 0.02° toward the front, 179.99° toward the right.',
      turnSentence: 'Rotate: tilt 0.02° toward the front, 179.99° toward the right.',
      label: 'Rotate in 3D',
      badge: 'Rotate',
      card: 'step',
      pictured: true,
    });
  });
});

describe('a 3D turn as its words say it', () => {
  it('rounds each part to a hundredth, and says −180 as the 180 a turn stores', () => {
    expect(foldTurn3dAsSaid({ frontBack: 12.345678, leftRight: -0.004, spin: -179.996 })).toEqual({
      frontBack: 12.35,
      leftRight: 0,
      spin: 180,
    });
    expect(
      Object.is(foldTurn3dAsSaid({ frontBack: -0.001, leftRight: 0, spin: 0 }).frontBack, 0)
    ).toBe(true);
  });
});

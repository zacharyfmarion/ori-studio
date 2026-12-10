import { describe, expect, it } from 'vitest';
import {
  TURN_NONE,
  TURN_RINGS,
  turnKept,
  turnMatrix,
  turnOf,
  type Turn3d,
} from '../../../paper3d/turn/turnGimbal';
import { apart, expectMat3Close, random } from '../../../paper3d/turn/turnGimbal.testSupport';
import { isFoldTurn3dAngle } from '../../document/foldSequenceDocument';
import {
  FOLD_FRONT_VIEW,
  FOLD_TOP_VIEW,
  applyMat3,
  dot,
  rotationAbout,
} from '../../canvas/placed/foldPlacedCamera';
import { foldEyeDirection } from '../../canvas/placed/foldPlacedViews';

/**
 * The gimbal (`paper3d/turn/turnGimbal.ts`) in Fold's 3D Rotate
 * (`implementation-plans/fold-3d-hold-still.md`, L1–L3): which way each angle
 * turns the model at Fold's top and front views, and that every angle it gives
 * is one a Fold file keeps (`isFoldTurn3dAngle`). These need Fold's named views
 * and file format, which the core's tests may not import
 * (`implementation-plans/pose-floor-rotation.md`, L17), so they stay beside
 * Fold's code; the gimbal is tested beside it (`turnGimbal.test.ts`).
 */

const DEGREE = Math.PI / 180;

describe('the gimbal (L1), about the table’s axes (section 15)', () => {
  it('tips the top toward the front for +front/back, to the right for +left/right, and spins counterclockwise from above', () => {
    // The top is the table's normal, where the top view's eye is; the front, where the level front view's is.
    const top = foldEyeDirection(FOLD_TOP_VIEW);
    const front = foldEyeDirection(FOLD_FRONT_VIEW);
    expect(apart(top, [0, 0, 1])).toBeLessThan(1e-15);
    expect(apart(front, [0, -1, 0])).toBeLessThan(1e-15);
    const up = (turn: Turn3d) => applyMat3(turnMatrix(turn), top);
    expect(dot(up({ ...TURN_NONE, frontBack: 30 }), front)).toBeGreaterThan(0.49);
    expect(dot(up({ ...TURN_NONE, frontBack: -30 }), front)).toBeLessThan(-0.49);
    // +x is right on screen at both views.
    expect(up({ ...TURN_NONE, leftRight: 30 })[0]).toBeGreaterThan(0.49);
    expect(up({ ...TURN_NONE, leftRight: -30 })[0]).toBeLessThan(-0.49);
    // Seen from above (down −z, y up the page), x turns toward +y: counterclockwise, as a flat Rotate's 'ccw'.
    const right = applyMat3(turnMatrix({ ...TURN_NONE, spin: 30 }), [1, 0, 0]);
    expect(right[1]).toBeGreaterThan(0.49);
    expectMat3Close(
      turnMatrix({ ...TURN_NONE, spin: 30 }),
      rotationAbout([0, 0, 1], 30 * DEGREE),
      15
    );
  });

  it('reads back the angles a turn was made of, each kept as a file keeps it', () => {
    const next = random(7);
    for (let i = 0; i < 200; i += 1) {
      const turn = {
        frontBack: turnKept((next() - 0.5) * 360),
        // Clear of gimbal lock, where front/back and spin share an axis.
        leftRight: turnKept((next() - 0.5) * 178),
        spin: turnKept((next() - 0.5) * 360),
      };
      const back = turnOf(turnMatrix(turn));
      expect(back.frontBack).toBeCloseTo(turn.frontBack, 5);
      expect(back.leftRight).toBeCloseTo(turn.leftRight, 5);
      expect(back.spin).toBeCloseTo(turn.spin, 5);
      for (const ring of TURN_RINGS) expect(isFoldTurn3dAngle(back[ring])).toBe(true);
    }
  });
});

describe('snap and wrap (L2, L3)', () => {
  it('keeps every angle as a file takes one, whatever wrapping it took', () => {
    const next = random(5);
    for (let i = 0; i < 2000; i += 1) {
      const kept = turnKept((next() - 0.5) * 2000);
      expect(isFoldTurn3dAngle(kept), String(kept)).toBe(true);
    }
  });
});

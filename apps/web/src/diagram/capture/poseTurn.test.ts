import { describe, expect, it } from 'vitest';
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import { FACE_ON, IDENTITY, rotationAbout } from '../../paper3d/roomCamera';
import { TURN_NONE, turnMatrix, type Turn3d } from '../../paper3d/turn/turnGimbal';
import {
  poseTurnOf,
  poseTurnOrient,
  poseTurnShown,
  samePoseOrient,
  withTurnInput,
} from './poseTurn';

/**
 * The turn of a step's model in Pose's 3D view
 * (`implementation-plans/pose-floor-rotation.md`, section 6, L6, L11, L12):
 * read from and written to the camera's orient, from the step's rest pose.
 */

const DEGREE = Math.PI / 180;

/** A Fold step's home orient, standing in: any rotation that is not the identity. */
const HOME: Mat3 = multiplyMat3(
  rotationAbout([0, 1, 0], 33 * DEGREE),
  multiplyMat3(rotationAbout([1, 0, 0], -71 * DEGREE), rotationAbout([0, 0, 1], 12 * DEGREE))
);

const RESTS: readonly [string, Mat3 | undefined][] = [
  ['an Edit-linked step (no orient)', undefined],
  ['a Fold step (its home orient)', HOME],
];

function expectMat3Close(actual: Mat3 | undefined, expected: Mat3 | undefined, digits = 12) {
  const a = actual ?? IDENTITY;
  const b = expected ?? IDENTITY;
  for (let k = 0; k < 9; k += 1) expect(a[k]).toBeCloseTo(b[k]!, digits);
}

function expectTurnClose(actual: Turn3d, expected: Turn3d) {
  expect(actual.frontBack).toBeCloseTo(expected.frontBack, 6);
  expect(actual.leftRight).toBeCloseTo(expected.leftRight, 6);
  expect(actual.spin).toBeCloseTo(expected.spin, 6);
}

describe('poseTurnOrient', () => {
  it.each(RESTS)('gives the rest pose itself for a zero turn on %s (L11)', (_, rest) => {
    expect(poseTurnOrient(TURN_NONE, rest)).toBe(rest);
    expect(poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 0 }, rest)).toBe(rest);
  });

  it.each(RESTS)(
    'gives the rest pose itself for angles that come round to no turn, on %s',
    (_, rest) => {
      expect(poseTurnOrient({ frontBack: 180, leftRight: 180, spin: 180 }, rest)).toBe(rest);
    }
  );

  it.each(RESTS)('turns the model in the table’s axes from the rest pose, on %s', (_, rest) => {
    const turn = { frontBack: 25, leftRight: -40, spin: 110 };
    // The model lies in the room at FACE_ON · orient (`roomRotation`): turned by G from where it rests.
    const shown = multiplyMat3(FACE_ON, poseTurnOrient(turn, rest)!);
    const expected = multiplyMat3(turnMatrix(turn), multiplyMat3(FACE_ON, rest ?? IDENTITY));
    expectMat3Close(shown, expected);
  });

  it('spins the model about the table’s normal, the axis the view’s yaw turns about', () => {
    const shown = multiplyMat3(
      FACE_ON,
      poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 30 }, HOME)!
    );
    const expected = multiplyMat3(
      rotationAbout([0, 0, 1], 30 * DEGREE),
      multiplyMat3(FACE_ON, HOME)
    );
    expectMat3Close(shown, expected);
  });
});

describe('poseTurnOf', () => {
  it.each(RESTS)('reads no turn from the rest pose itself, on %s', (_, rest) => {
    expect(poseTurnOf(rest, rest)).toEqual(TURN_NONE);
  });

  it('reads the turn of an orient from no orient as from the identity', () => {
    const turn = { frontBack: 10, leftRight: 20, spin: 30 };
    const orient = poseTurnOrient(turn, undefined);
    expect(poseTurnOf(orient, undefined)).toEqual(poseTurnOf(orient, IDENTITY));
  });

  const TURNS: readonly Turn3d[] = [
    { frontBack: 10, leftRight: 0, spin: 0 },
    { frontBack: 0, leftRight: -35, spin: 0 },
    { frontBack: 0, leftRight: 0, spin: 165 },
    { frontBack: -120, leftRight: 45, spin: -75 },
    { frontBack: 179, leftRight: -89, spin: 180 },
    { frontBack: 12.345678, leftRight: 60.5, spin: -0.25 },
  ];
  for (const [name, rest] of RESTS) {
    it.each(TURNS)(`reads back the turn it wrote, on ${name}: %o`, (turn) => {
      expectTurnClose(poseTurnOf(poseTurnOrient(turn, rest), rest), turn);
    });
  }
});

describe('poseTurnShown', () => {
  it.each(RESTS)(
    'keeps left/right past a quarter turn while the orient is still the one it made, on %s (L12)',
    (_, rest) => {
      for (const set of [
        { frontBack: 10, leftRight: 120, spin: 30 },
        { frontBack: -15, leftRight: -135, spin: 0 },
        { frontBack: 0, leftRight: 180, spin: 0 },
      ]) {
        const orient = poseTurnOrient(set, rest);
        // The gimbal alone reads another three angles of the same rotation.
        const read = poseTurnOf(orient, rest);
        expect(Math.abs(read.leftRight)).toBeLessThanOrEqual(90);
        expectMat3Close(poseTurnOrient(read, rest), orient, 9);
        // The angles last set are kept.
        expect(poseTurnShown(orient, rest, set)).toBe(set);
      }
    }
  );

  it.each(RESTS)(
    'reads the orient again once it is not the one the memo makes, on %s',
    (_, rest) => {
      const set = { frontBack: 10, leftRight: 120, spin: 30 };
      const moved = poseTurnOrient({ frontBack: 10, leftRight: 120, spin: 31 }, rest);
      expect(poseTurnShown(moved, rest, set)).toEqual(poseTurnOf(moved, rest));
      // With no memo, the orient read.
      const orient = poseTurnOrient(set, rest);
      expect(poseTurnShown(orient, rest, null)).toEqual(poseTurnOf(orient, rest));
    }
  );

  it('keeps the memo across an orient equal to its own to 1e-9, as one stored and read back', () => {
    const set = { frontBack: 0, leftRight: 120.123456, spin: 0 };
    const orient = poseTurnOrient(set, HOME)!;
    const stored = orient.map((value) => value + 5e-10) as unknown as Mat3;
    expect(poseTurnShown(stored, HOME, set)).toBe(set);
    const moved = orient.map((value) => value + 5e-9) as unknown as Mat3;
    expect(poseTurnShown(moved, HOME, set)).not.toBe(set);
  });

  it('keeps a zero memo on the rest pose itself', () => {
    expect(poseTurnShown(HOME, HOME, TURN_NONE)).toBe(TURN_NONE);
    expect(poseTurnShown(undefined, undefined, TURN_NONE)).toBe(TURN_NONE);
  });
});

describe('samePoseOrient', () => {
  it('takes no orient for the identity, and compares each entry to 1e-9', () => {
    expect(samePoseOrient(undefined, undefined)).toBe(true);
    expect(samePoseOrient(undefined, IDENTITY)).toBe(true);
    expect(samePoseOrient(HOME, undefined)).toBe(false);
    expect(samePoseOrient(HOME, HOME.map((v) => v + 1e-10) as unknown as Mat3)).toBe(true);
    expect(samePoseOrient(HOME, HOME.map((v) => v + 1e-8) as unknown as Mat3)).toBe(false);
  });
});

describe('withTurnInput', () => {
  it('says the rings, the fields, or both', () => {
    expect(withTurnInput(undefined, 'rings')).toBe('rings');
    expect(withTurnInput(undefined, 'fields')).toBe('fields');
    expect(withTurnInput('rings', 'rings')).toBe('rings');
    expect(withTurnInput('fields', 'fields')).toBe('fields');
    expect(withTurnInput('rings', 'fields')).toBe('mixed');
    expect(withTurnInput('fields', 'rings')).toBe('mixed');
    expect(withTurnInput('mixed', 'rings')).toBe('mixed');
  });
});

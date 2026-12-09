import { describe, expect, it } from 'vitest';
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import { FACE_ON, IDENTITY, rotationAbout } from '../../paper3d/roomCamera';
import { TURN_NONE, turnMatrix, type Turn3d } from '../../paper3d/turn/turnGimbal';
import {
  POSE_TURN_MEMO_SIZE,
  poseTurnOf,
  poseTurnOrient,
  poseTurnRead,
  poseTurnZero,
  samePoseOrient,
  withPoseTurnRead,
  withTurnInput,
  type PoseTurnMemo,
} from './poseTurn';

/**
 * The turn of a step's model in Pose's 3D view
 * (`implementation-plans/pose-floor-rotation.md`, section 6, L6, L11, L12,
 * L13): read from and written to the camera's orient, from the count's zero.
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

describe('poseTurnZero (L11)', () => {
  const STORED = poseTurnOrient({ frontBack: 20, leftRight: -10, spin: 75 }, HOME)!;
  const nudged = (orient: Mat3) => orient.map((value) => value + 5e-10) as unknown as Mat3;

  it('is the rest pose itself for an orient that is the rest pose to 1e-9: no orient on an Edit-linked step', () => {
    expect(poseTurnZero(nudged(IDENTITY), undefined, STORED)).toBeUndefined();
    expect(poseTurnZero(undefined, undefined, STORED)).toBeUndefined();
    expect(poseTurnZero(nudged(HOME), HOME, STORED)).toBe(HOME);
  });

  it('is the stored camera’s own orient for an orient that is its pose to 1e-9, and the orient otherwise', () => {
    expect(poseTurnZero(nudged(STORED), HOME, STORED)).toBe(STORED);
    const other = poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 5 }, STORED)!;
    expect(poseTurnZero(other, HOME, STORED)).toBe(other);
  });
});

describe('poseTurnRead: the memo (L12, L13)', () => {
  const STORED = poseTurnOrient({ frontBack: 20, leftRight: -10, spin: 75 }, HOME)!;
  /** A Fold step at its stored camera or away from it; `restAt` for another rest pose, none included. */
  const stepAt = (atStored: boolean) => ({ rest: HOME, stored: STORED, atStored });
  const restAt = (rest: Mat3 | undefined) => ({ rest, stored: STORED, atStored: true });
  /** What the fields read at `turn` from `zero`, the orient it makes. */
  const reading = (turn: Turn3d, zero: Mat3 | undefined, stored = false): PoseTurnMemo => ({
    orient: poseTurnOrient(turn, zero),
    turn,
    zero,
    stored,
  });

  it('starts the count at the first pose read: 0 there, the pose its zero', () => {
    expect(poseTurnRead([], STORED, stepAt(true))).toEqual({
      orient: STORED,
      turn: TURN_NONE,
      zero: STORED,
      stored: true,
    });
    const elsewhere = poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 5 }, STORED)!;
    expect(poseTurnRead([], elsewhere, stepAt(false))).toMatchObject({
      turn: TURN_NONE,
      zero: elsewhere,
      stored: false,
    });
  });

  it.each(RESTS)(
    'keeps left/right past a quarter turn while the orient is still the one it made, from %s',
    (_, zero) => {
      for (const set of [
        { frontBack: 10, leftRight: 120, spin: 30 },
        { frontBack: -15, leftRight: -135, spin: 0 },
        { frontBack: 0, leftRight: 180, spin: 0 },
      ]) {
        const read = reading(set, zero);
        // The gimbal alone reads another three angles of the same rotation.
        const gimbal = poseTurnOf(read.orient, zero);
        expect(Math.abs(gimbal.leftRight)).toBeLessThanOrEqual(90);
        expectMat3Close(poseTurnOrient(gimbal, zero), read.orient, 9);
        // The angles set are kept, for an orbit, and for the stored camera's echo.
        expect(poseTurnRead([read], read.orient, stepAt(false))).toBe(read);
        expect(poseTurnRead([read], read.orient, stepAt(true))).toEqual({ ...read, stored: true });
      }
    }
  );

  it('keeps the reading across an orient equal to its own to 1e-9, as one stored and read back', () => {
    const read = reading({ frontBack: 0, leftRight: 120.123456, spin: 0 }, STORED);
    const echo = read.orient!.map((value) => value + 5e-10) as unknown as Mat3;
    expect(poseTurnRead([read], echo, stepAt(false))).toBe(read);
    const moved = read.orient!.map((value) => value + 5e-9) as unknown as Mat3;
    expect(poseTurnRead([read], moved, stepAt(false)).turn).not.toBe(read.turn);
  });

  it('reads an orient the view’s own hand moved (a roll) from the zero, which stays', () => {
    const read = reading({ frontBack: 0, leftRight: 0, spin: 30 }, STORED);
    const rolled = multiplyMat3(rotationAbout([1, 0, 0], 0.3), read.orient!);
    expect(poseTurnRead([read], rolled, stepAt(false))).toEqual({
      orient: rolled,
      turn: poseTurnOf(rolled, STORED),
      zero: STORED,
      stored: false,
    });
  });

  it('brings back what an undo or a redo returns to: the angles last read there and the zero then, or 0 where none was', () => {
    const upright = poseTurnOrient({ frontBack: 40, leftRight: 0, spin: 0 }, STORED)!;
    const before = reading({ frontBack: 0, leftRight: 0, spin: 30 }, STORED, true);
    const after = reading({ frontBack: 0, leftRight: 0, spin: 12 }, upright);
    const memo = [after, before];
    expect(poseTurnRead(memo, before.orient, stepAt(true))).toEqual(before);
    // A pose the fields never showed: the count starts there.
    const unseen = poseTurnOrient({ frontBack: 0, leftRight: 33, spin: 0 }, STORED)!;
    expect(poseTurnRead(memo, unseen, stepAt(true))).toEqual({
      orient: unseen,
      turn: TURN_NONE,
      zero: unseen,
      stored: true,
    });
  });

  it.each(RESTS)(
    'reads 0 at the rest pose the stored camera comes back to, whatever it read there before, on %s',
    (_, rest) => {
      // Once read at 45° from another zero: Reset and View From Above still read 0 there, the rest pose the zero.
      const elsewhere = poseTurnOrient({ frontBack: 0, leftRight: 0, spin: -45 }, rest);
      const there = {
        orient: rest,
        turn: { frontBack: 0, leftRight: 0, spin: 45 },
        zero: elsewhere,
        stored: true,
      };
      const head = reading({ frontBack: 0, leftRight: 0, spin: 60 }, elsewhere);
      const read = poseTurnRead([head, there], rest, restAt(rest));
      expect(read.turn).toEqual(TURN_NONE);
      expect(read.zero).toBe(rest);
    }
  );
});

describe('withPoseTurnRead', () => {
  const at = (spin: number, stored: boolean): PoseTurnMemo => ({
    orient: poseTurnOrient({ frontBack: 0, leftRight: 0, spin }, HOME),
    turn: { frontBack: 0, leftRight: 0, spin },
    zero: HOME,
    stored,
  });

  it('puts the reading first: a head never stored gives way, and an older reading of its orient goes', () => {
    const a = at(10, true);
    const b = at(20, false);
    const c = at(30, false);
    let memo = withPoseTurnRead([], a);
    expect(memo).toEqual([a]);
    memo = withPoseTurnRead(memo, b);
    expect(memo).toEqual([b, a]);
    // The pose on screen moved on before it was stored: it gives way.
    memo = withPoseTurnRead(memo, c);
    expect(memo).toEqual([c, a]);
    // Back at a's pose, read again: its older reading goes.
    const again = { ...at(10, true), turn: { frontBack: 5, leftRight: 0, spin: 0 } };
    expect(withPoseTurnRead(memo, again)).toEqual([again]);
  });

  it('is the same memo for the reading it has, and keeps a step’s undo history of poses', () => {
    const memo = withPoseTurnRead([], at(10, true));
    expect(withPoseTurnRead(memo, memo[0]!)).toBe(memo);
    let long: readonly PoseTurnMemo[] = [];
    for (let k = 0; k < POSE_TURN_MEMO_SIZE + 20; k += 1)
      long = withPoseTurnRead(long, at(k + 1, true));
    expect(long).toHaveLength(POSE_TURN_MEMO_SIZE);
    expect(long[0]!.turn.spin).toBe(POSE_TURN_MEMO_SIZE + 20);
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

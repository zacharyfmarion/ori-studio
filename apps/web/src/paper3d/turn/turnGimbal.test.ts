import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { applyMat3, cross, normalize, rotationAbout, type Vec3 } from '../roomCamera';
import {
  TURN_NONE,
  TURN_RINGS,
  pendingTurnRotation,
  turnRingFrame,
  turnAngle,
  turnKept,
  turnMatrix,
  turnOf,
  turnSnap,
  turnWrap,
  isTurnNone,
  withTurnRing,
  type Turn3d,
  type TurnRing,
  type TurnRingFrame,
} from './turnGimbal';
import { apart, expectMat3Close, random } from './turnGimbal.testSupport';

/**
 * The gimbal (`turnGimbal.ts`). Which way each angle turns the model at Fold's
 * named views, and that its angles are ones a Fold file keeps, are pinned
 * beside Fold's code (`fold/tools/rotate/foldTurnGimbal.test.ts`), which this
 * core's tests may not import (`implementation-plans/pose-floor-rotation.md`,
 * L17).
 */

const DEGREE = Math.PI / 180;

/** How far, in radians, a stored turn lands from the rotation it was read from. */
function landedOff(turn: Turn3d, rotation: Mat3): number {
  return turnAngle(multiplyMat3(transposeMat3(turnMatrix(turn)), rotation));
}

/** A turn of three random angles, each kept as a file keeps one. */
function randomTurn(next: () => number): Turn3d {
  return {
    frontBack: turnKept((next() - 0.5) * 360),
    leftRight: turnKept((next() - 0.5) * 360),
    spin: turnKept((next() - 0.5) * 360),
  };
}

/*
 * Stages 1–4's gimbal, as it was at ceb6b41e9: the held face stood up, facing
 * you, x right, y up, z toward the eye. The table's axes are those turned by
 * M = Rx(90°) (section 15), and the gimbal is pinned to these through M.
 */
const M: Mat3 = [1, 0, 0, 0, 0, -1, 0, 1, 0];
const onTable = (g: Mat3): Mat3 => multiplyMat3(M, multiplyMat3(g, transposeMat3(M)));
const standingUp = (g: Mat3): Mat3 => multiplyMat3(transposeMat3(M), multiplyMat3(g, M));

/** Stages 1–4's G: Ry(spin) · Rz(−leftRight) · Rx(frontBack). */
function standingMatrix(turn: Turn3d): Mat3 {
  return multiplyMat3(
    rotationAbout([0, 1, 0], turn.spin * DEGREE),
    multiplyMat3(
      rotationAbout([0, 0, 1], -turn.leftRight * DEGREE),
      rotationAbout([1, 0, 0], turn.frontBack * DEGREE)
    )
  );
}

/** Stages 1–4's reading of a rotation, its lock at 1e-12 included. */
function standingTurnOf(rotation: Mat3): Turn3d {
  const cosLeftRight = Math.hypot(rotation[4]!, rotation[5]!);
  const leftRight = Math.atan2(-rotation[3]!, cosLeftRight);
  const frontBack = cosLeftRight > 1e-12 ? Math.atan2(-rotation[5]!, rotation[4]!) : 0;
  const spun = multiplyMat3(
    rotation,
    multiplyMat3(rotationAbout([1, 0, 0], -frontBack), rotationAbout([0, 0, 1], leftRight))
  );
  const spin = Math.atan2(spun[2]! - spun[6]!, spun[0]! + spun[8]!);
  return {
    frontBack: turnKept(frontBack / DEGREE),
    leftRight: turnKept(leftRight / DEGREE),
    spin: turnKept(spin / DEGREE),
  };
}

/** Stages 1–4's ring frames. */
function standingRingFrame(turn: Turn3d, ring: TurnRing): TurnRingFrame {
  const spun = rotationAbout([0, 1, 0], turn.spin * DEGREE);
  const frame = (axis: Vec3, u: Vec3): TurnRingFrame => ({ axis, u, w: cross(axis, u) });
  switch (ring) {
    case 'spin':
      return frame([0, 1, 0], [1, 0, 0]);
    case 'leftRight':
      return frame(applyMat3(spun, [0, 0, -1]), [0, 1, 0]);
    case 'frontBack': {
      const tilted = multiplyMat3(spun, rotationAbout([0, 0, 1], -turn.leftRight * DEGREE));
      return frame(applyMat3(tilted, [1, 0, 0]), applyMat3(tilted, [0, 0, -1]));
    }
  }
}

describe('the gimbal (L1), about the table’s axes (section 15)', () => {
  it('turns front/back, then left/right, then spin, about the room’s fixed axes', () => {
    const turn = { frontBack: 20, leftRight: -35, spin: 110 };
    expectMat3Close(
      turnMatrix(turn),
      multiplyMat3(
        rotationAbout([0, 0, 1], 110 * DEGREE),
        multiplyMat3(rotationAbout([0, 1, 0], -35 * DEGREE), rotationAbout([1, 0, 0], 20 * DEGREE))
      )
    );
  });

  it('is stages 1–4’s G conjugated by M, from the same angles', () => {
    const next = random(23);
    const turns = Array.from({ length: 2000 }, () => randomTurn(next));
    // Quarter and half turns, and the lock, among them.
    for (const frontBack of [-90, 0, 90, 180])
      for (const leftRight of [-90, 0, 90, 180])
        for (const spin of [-90, 0, 90, 180]) turns.push({ frontBack, leftRight, spin });
    for (const turn of turns)
      expect(apart(turnMatrix(turn), onTable(standingMatrix(turn)))).toBeLessThanOrEqual(1e-15);
  });

  it('reads a rotation as stages 1–4 read it turned by Mᵀ, the lock included', () => {
    const next = random(29);
    const rotations: Mat3[] = [];
    for (let i = 0; i < 2000; i += 1) {
      const axis = normalize([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 0, 1];
      rotations.push(rotationAbout(axis, (next() - 0.5) * 2 * Math.PI));
    }
    for (const leftRight of [90, -90, 89.999999, -89.999999])
      rotations.push(turnMatrix({ frontBack: 25, leftRight, spin: 40 }));
    for (const rotation of rotations) {
      const table = turnOf(rotation);
      const standing = standingTurnOf(standingUp(rotation));
      // To the last kept digit: the two read the same entries, summed in another order at most.
      for (const ring of TURN_RINGS)
        expect(Math.abs(turnWrap(table[ring] - standing[ring]))).toBeLessThanOrEqual(1.000001e-6);
    }
  });

  it('gives a rotation’s angles that make it again, to the angles’ kept precision', () => {
    const next = random(11);
    for (let i = 0; i < 100; i += 1) {
      const axis = normalize([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 1, 0];
      const rotation = rotationAbout(axis, (next() - 0.5) * 2 * Math.PI);
      // A millionth of a degree is 1.7e-8 rad: each entry to well under 1e-7.
      expectMat3Close(turnMatrix(turnOf(rotation)), rotation, 7);
    }
  });

  it('puts the whole turn in spin at gimbal lock, front/back 0', () => {
    for (const leftRight of [90, -90]) {
      const rotation = turnMatrix({ frontBack: 25, leftRight, spin: 40 });
      const back = turnOf(rotation);
      expect(back.frontBack).toBe(0);
      expect(back.leftRight).toBe(leftRight);
      expectMat3Close(turnMatrix(back), rotation, 9);
    }
  });

  it('keeps a typed front/back a hair short of the lock: the turn reads back as typed', () => {
    // A typed angle keeps a millionth of a degree, so 89.999999 is as near a quarter turn as one comes.
    const next = random(13);
    for (const leftRight of [89.999, 89.999999, -89.999, -89.999999]) {
      expect(turnOf(turnMatrix({ frontBack: 30, leftRight, spin: 0 }))).toEqual({
        frontBack: 30,
        leftRight,
        spin: 0,
      });
      for (let i = 0; i < 50; i += 1) {
        const turn = {
          frontBack: turnKept((next() - 0.5) * 360),
          leftRight,
          spin: turnKept((next() - 0.5) * 360),
        };
        expect(turnOf(turnMatrix(turn))).toEqual(turn);
      }
    }
    // Finer than a field keeps, 1e-9° short: still clear of the lock, so front/back stays front/back.
    const hair = turnMatrix({ frontBack: 30, leftRight: 90 - 1e-9, spin: 0 });
    const back = turnOf(hair);
    expect(back).toEqual({ frontBack: 30, leftRight: 90, spin: 0 });
    expect(landedOff(back, hair)).toBeLessThan(1e-10);
  });

  it('lands a turn made near the lock where it was made, to the angles’ kept precision', () => {
    // As a turn after a Set upright press is made: a product, carrying its rounding. Near the lock
    // front/back is read from entries as small as cos(left/right); spin takes up the error.
    const next = random(19);
    for (const shortBy of [1e-11, 1e-10, 1e-9, 1e-8, 1e-7, 1e-6, 1e-5]) {
      for (let i = 0; i < 50; i += 1) {
        const sign = next() < 0.5 ? -1 : 1;
        const made = multiplyMat3(
          rotationAbout([0, 0, 1], (next() - 0.5) * 2 * Math.PI),
          multiplyMat3(
            rotationAbout([0, 1, 0], sign * (Math.PI / 2 - shortBy)),
            rotationAbout([1, 0, 0], (next() - 0.5) * 2 * Math.PI)
          )
        );
        const q = rotationAbout(
          normalize([next() - 0.5, next() - 0.5, next() - 0.5])!,
          next() * Math.PI
        );
        const rotation = multiplyMat3(multiplyMat3(made, q), transposeMat3(q));
        // Three angles, each kept to half a millionth of a degree: 2.6e-8 rad at most.
        expect(landedOff(turnOf(rotation), rotation)).toBeLessThan(3e-8);
      }
    }
  });
});

describe('ring frames', () => {
  it('turns the model by δ about the ring’s axis when its angle grows by δ, and no other angle moves', () => {
    const next = random(3);
    for (let i = 0; i < 50; i += 1) {
      const turn = {
        frontBack: turnKept((next() - 0.5) * 300),
        leftRight: turnKept((next() - 0.5) * 160),
        spin: turnKept((next() - 0.5) * 300),
      };
      for (const ring of TURN_RINGS) {
        const frame = turnRingFrame(turn, ring);
        const delta = 7;
        const turned = withTurnRing(turn, ring, turn[ring] + delta);
        expectMat3Close(
          turnMatrix(turned),
          multiplyMat3(rotationAbout(frame.axis, delta * DEGREE), turnMatrix(turn)),
          9
        );
        for (const other of TURN_RINGS) if (other !== ring) expect(turned[other]).toBe(turn[other]);
      }
    }
  });

  it('nests the rings as G is composed: spin never moves, left/right is spun, front/back spun and tilted', () => {
    const turn = { frontBack: 10, leftRight: 30, spin: 90 };
    expect(turnRingFrame(turn, 'spin').axis).toEqual([0, 0, 1]);
    const leftRight = turnRingFrame(turn, 'leftRight').axis;
    // Ry(b) about y, spun a quarter turn about z: y goes to −x.
    expect(leftRight[0]).toBeCloseTo(-1, 12);
    expect(leftRight[1]).toBeCloseTo(0, 12);
    expect(leftRight[2]).toBeCloseTo(0, 12);
    const frontBack = turnRingFrame(turn, 'frontBack').axis;
    const expected = applyMat3(
      multiplyMat3(rotationAbout([0, 0, 1], 90 * DEGREE), rotationAbout([0, 1, 0], 30 * DEGREE)),
      [1, 0, 0]
    );
    for (let k = 0; k < 3; k += 1) expect(frontBack[k]).toBeCloseTo(expected[k]!, 12);
  });

  it('is stages 1–4’s frame turned by M, ring by ring', () => {
    const next = random(31);
    for (let i = 0; i < 200; i += 1) {
      const turn = randomTurn(next);
      for (const ring of TURN_RINGS) {
        const frame = turnRingFrame(turn, ring);
        const standing = standingRingFrame(turn, ring);
        for (const part of ['axis', 'u', 'w'] as const)
          expect(apart(frame[part], applyMat3(M, standing[part]))).toBeLessThanOrEqual(1e-15);
      }
    }
  });
});

describe('snap and wrap (L2, L3)', () => {
  it('rounds a ring’s angle to whole degrees, or its absolute angle to 15° with Shift', () => {
    expect(turnSnap(22.4, false)).toBe(22);
    expect(turnSnap(22.6, false)).toBe(23);
    expect(turnSnap(22.6, true)).toBe(30);
    expect(turnSnap(7.4, true)).toBe(0);
    expect(turnSnap(-7.6, true)).toBe(-15);
    expect(turnSnap(187, false)).toBe(-173);
  });

  it('wraps into (−180, 180]: a half turn is 180, and −0 is 0', () => {
    expect(turnWrap(180)).toBe(180);
    expect(turnWrap(-180)).toBe(180);
    expect(turnWrap(540)).toBe(180);
    expect(turnWrap(181)).toBe(-179);
    expect(turnWrap(-181)).toBe(179);
    expect(Object.is(turnWrap(-0), 0)).toBe(true);
    expect(Object.is(turnWrap(-360), 0)).toBe(true);
  });

  it('keeps a typed angle to a millionth of a degree: 22.5 stays 22.5', () => {
    expect(turnKept(22.5)).toBe(22.5);
    expect(turnKept(12.34567891)).toBe(12.345679);
    expect(turnKept(359.9999999)).toBe(0);
    expect(turnKept(-179.9999999)).toBe(180);
  });
});

describe('no turn (section 6)', () => {
  it('is no turn at or under 1e-7 rad from the identity', () => {
    expect(isTurnNone(turnMatrix(TURN_NONE))).toBe(true);
    expect(isTurnNone(rotationAbout([0, 1, 0], 0.9e-7))).toBe(true);
    expect(isTurnNone(rotationAbout([0, 1, 0], 1.1e-7))).toBe(false);
    expect(turnAngle(rotationAbout(normalize([1, 2, 3])!, 0.4))).toBeCloseTo(0.4, 12);
  });

  it('shows a pending turn as the fields’ turn after Set upright’s', () => {
    const upright = rotationAbout([1, 0, 0], 0.3);
    // Stages 1–4's spin 12, re-expressed in the table's angles (section 15).
    const turn = { frontBack: 0, leftRight: 12, spin: 0 };
    expectMat3Close(pendingTurnRotation(turn, upright), multiplyMat3(turnMatrix(turn), upright));
    expectMat3Close(pendingTurnRotation(turn, null), turnMatrix(turn));
  });
});

import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { isFoldTurn3dAngle, type FoldTurn3d } from '../../document/foldSequenceDocument';
import {
  FOLD_FRONT_VIEW,
  FOLD_TOP_VIEW,
  applyMat3,
  cross,
  dot,
  normalize,
  rotationAbout,
  type Vec3,
} from '../../canvas/placed/foldPlacedCamera';
import { foldEyeDirection } from '../../canvas/placed/foldPlacedViews';
import {
  FOLD_RINGS,
  FOLD_TURN_NONE,
  foldPendingRotation,
  foldRingFrame,
  foldTurnAngle,
  foldTurnKept,
  foldTurnMatrix,
  foldTurnOf,
  foldTurnSnap,
  foldTurnWrap,
  isFoldTurnNone,
  withFoldRing,
  type FoldRing,
  type FoldRingFrame,
} from './foldTurnGimbal';

const DEGREE = Math.PI / 180;

function expectMat3Close(actual: Mat3, expected: Mat3, digits = 12) {
  for (let i = 0; i < 9; i += 1) expect(actual[i]).toBeCloseTo(expected[i]!, digits);
}

/** The largest difference between two matrices or vectors, entry by entry. */
function apart(a: readonly number[], b: readonly number[]): number {
  return Math.max(...a.map((x, i) => Math.abs(x - b[i]!)));
}

/** How far, in radians, a stored turn lands from the rotation it was read from. */
function landedOff(turn: FoldTurn3d, rotation: Mat3): number {
  return foldTurnAngle(multiplyMat3(transposeMat3(foldTurnMatrix(turn)), rotation));
}

/** A seeded generator, so a failure names the same turns every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A turn of three random angles, each kept as a file keeps one. */
function randomTurn(next: () => number): FoldTurn3d {
  return {
    frontBack: foldTurnKept((next() - 0.5) * 360),
    leftRight: foldTurnKept((next() - 0.5) * 360),
    spin: foldTurnKept((next() - 0.5) * 360),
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
function standingMatrix(turn: FoldTurn3d): Mat3 {
  return multiplyMat3(
    rotationAbout([0, 1, 0], turn.spin * DEGREE),
    multiplyMat3(
      rotationAbout([0, 0, 1], -turn.leftRight * DEGREE),
      rotationAbout([1, 0, 0], turn.frontBack * DEGREE)
    )
  );
}

/** Stages 1–4's reading of a rotation, its lock at 1e-12 included. */
function standingTurnOf(rotation: Mat3): FoldTurn3d {
  const cosLeftRight = Math.hypot(rotation[4]!, rotation[5]!);
  const leftRight = Math.atan2(-rotation[3]!, cosLeftRight);
  const frontBack = cosLeftRight > 1e-12 ? Math.atan2(-rotation[5]!, rotation[4]!) : 0;
  const spun = multiplyMat3(
    rotation,
    multiplyMat3(rotationAbout([1, 0, 0], -frontBack), rotationAbout([0, 0, 1], leftRight))
  );
  const spin = Math.atan2(spun[2]! - spun[6]!, spun[0]! + spun[8]!);
  return {
    frontBack: foldTurnKept(frontBack / DEGREE),
    leftRight: foldTurnKept(leftRight / DEGREE),
    spin: foldTurnKept(spin / DEGREE),
  };
}

/** Stages 1–4's ring frames. */
function standingRingFrame(turn: FoldTurn3d, ring: FoldRing): FoldRingFrame {
  const spun = rotationAbout([0, 1, 0], turn.spin * DEGREE);
  const frame = (axis: Vec3, u: Vec3): FoldRingFrame => ({ axis, u, w: cross(axis, u) });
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
      foldTurnMatrix(turn),
      multiplyMat3(
        rotationAbout([0, 0, 1], 110 * DEGREE),
        multiplyMat3(rotationAbout([0, 1, 0], -35 * DEGREE), rotationAbout([1, 0, 0], 20 * DEGREE))
      )
    );
  });

  it('tips the top toward the front for +front/back, to the right for +left/right, and spins counterclockwise from above', () => {
    // The top is the table's normal, where the top view's eye is; the front, where the level front view's is.
    const top = foldEyeDirection(FOLD_TOP_VIEW);
    const front = foldEyeDirection(FOLD_FRONT_VIEW);
    expect(apart(top, [0, 0, 1])).toBeLessThan(1e-15);
    expect(apart(front, [0, -1, 0])).toBeLessThan(1e-15);
    const up = (turn: FoldTurn3d) => applyMat3(foldTurnMatrix(turn), top);
    expect(dot(up({ ...FOLD_TURN_NONE, frontBack: 30 }), front)).toBeGreaterThan(0.49);
    expect(dot(up({ ...FOLD_TURN_NONE, frontBack: -30 }), front)).toBeLessThan(-0.49);
    // +x is right on screen at both views.
    expect(up({ ...FOLD_TURN_NONE, leftRight: 30 })[0]).toBeGreaterThan(0.49);
    expect(up({ ...FOLD_TURN_NONE, leftRight: -30 })[0]).toBeLessThan(-0.49);
    // Seen from above (down −z, y up the page), x turns toward +y: counterclockwise, as a flat Rotate's 'ccw'.
    const right = applyMat3(foldTurnMatrix({ ...FOLD_TURN_NONE, spin: 30 }), [1, 0, 0]);
    expect(right[1]).toBeGreaterThan(0.49);
    expectMat3Close(
      foldTurnMatrix({ ...FOLD_TURN_NONE, spin: 30 }),
      rotationAbout([0, 0, 1], 30 * DEGREE),
      15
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
      expect(apart(foldTurnMatrix(turn), onTable(standingMatrix(turn)))).toBeLessThanOrEqual(1e-15);
  });

  it('reads a rotation as stages 1–4 read it turned by Mᵀ, the lock included', () => {
    const next = random(29);
    const rotations: Mat3[] = [];
    for (let i = 0; i < 2000; i += 1) {
      const axis = normalize([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 0, 1];
      rotations.push(rotationAbout(axis, (next() - 0.5) * 2 * Math.PI));
    }
    for (const leftRight of [90, -90, 89.999999, -89.999999])
      rotations.push(foldTurnMatrix({ frontBack: 25, leftRight, spin: 40 }));
    for (const rotation of rotations) {
      const table = foldTurnOf(rotation);
      const standing = standingTurnOf(standingUp(rotation));
      // To the last kept digit: the two read the same entries, summed in another order at most.
      for (const ring of FOLD_RINGS)
        expect(Math.abs(foldTurnWrap(table[ring] - standing[ring]))).toBeLessThanOrEqual(
          1.000001e-6
        );
    }
  });

  it('reads back the angles a turn was made of, each kept as a file keeps it', () => {
    const next = random(7);
    for (let i = 0; i < 200; i += 1) {
      const turn = {
        frontBack: foldTurnKept((next() - 0.5) * 360),
        // Clear of gimbal lock, where front/back and spin share an axis.
        leftRight: foldTurnKept((next() - 0.5) * 178),
        spin: foldTurnKept((next() - 0.5) * 360),
      };
      const back = foldTurnOf(foldTurnMatrix(turn));
      expect(back.frontBack).toBeCloseTo(turn.frontBack, 5);
      expect(back.leftRight).toBeCloseTo(turn.leftRight, 5);
      expect(back.spin).toBeCloseTo(turn.spin, 5);
      for (const ring of FOLD_RINGS) expect(isFoldTurn3dAngle(back[ring])).toBe(true);
    }
  });

  it('gives a rotation’s angles that make it again, to the angles’ kept precision', () => {
    const next = random(11);
    for (let i = 0; i < 100; i += 1) {
      const axis = normalize([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 1, 0];
      const rotation = rotationAbout(axis, (next() - 0.5) * 2 * Math.PI);
      // A millionth of a degree is 1.7e-8 rad: each entry to well under 1e-7.
      expectMat3Close(foldTurnMatrix(foldTurnOf(rotation)), rotation, 7);
    }
  });

  it('puts the whole turn in spin at gimbal lock, front/back 0', () => {
    for (const leftRight of [90, -90]) {
      const rotation = foldTurnMatrix({ frontBack: 25, leftRight, spin: 40 });
      const back = foldTurnOf(rotation);
      expect(back.frontBack).toBe(0);
      expect(back.leftRight).toBe(leftRight);
      expectMat3Close(foldTurnMatrix(back), rotation, 9);
    }
  });

  it('keeps a typed front/back a hair short of the lock: the turn reads back as typed', () => {
    // A typed angle keeps a millionth of a degree, so 89.999999 is as near a quarter turn as one comes.
    const next = random(13);
    for (const leftRight of [89.999, 89.999999, -89.999, -89.999999]) {
      expect(foldTurnOf(foldTurnMatrix({ frontBack: 30, leftRight, spin: 0 }))).toEqual({
        frontBack: 30,
        leftRight,
        spin: 0,
      });
      for (let i = 0; i < 50; i += 1) {
        const turn = {
          frontBack: foldTurnKept((next() - 0.5) * 360),
          leftRight,
          spin: foldTurnKept((next() - 0.5) * 360),
        };
        expect(foldTurnOf(foldTurnMatrix(turn))).toEqual(turn);
      }
    }
    // Finer than a field keeps, 1e-9° short: still clear of the lock, so front/back stays front/back.
    const hair = foldTurnMatrix({ frontBack: 30, leftRight: 90 - 1e-9, spin: 0 });
    const back = foldTurnOf(hair);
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
        expect(landedOff(foldTurnOf(rotation), rotation)).toBeLessThan(3e-8);
      }
    }
  });
});

describe('ring frames', () => {
  it('turns the model by δ about the ring’s axis when its angle grows by δ, and no other angle moves', () => {
    const next = random(3);
    for (let i = 0; i < 50; i += 1) {
      const turn = {
        frontBack: foldTurnKept((next() - 0.5) * 300),
        leftRight: foldTurnKept((next() - 0.5) * 160),
        spin: foldTurnKept((next() - 0.5) * 300),
      };
      for (const ring of FOLD_RINGS) {
        const frame = foldRingFrame(turn, ring);
        const delta = 7;
        const turned = withFoldRing(turn, ring, turn[ring] + delta);
        expectMat3Close(
          foldTurnMatrix(turned),
          multiplyMat3(rotationAbout(frame.axis, delta * DEGREE), foldTurnMatrix(turn)),
          9
        );
        for (const other of FOLD_RINGS) if (other !== ring) expect(turned[other]).toBe(turn[other]);
      }
    }
  });

  it('nests the rings as G is composed: spin never moves, left/right is spun, front/back spun and tilted', () => {
    const turn = { frontBack: 10, leftRight: 30, spin: 90 };
    expect(foldRingFrame(turn, 'spin').axis).toEqual([0, 0, 1]);
    const leftRight = foldRingFrame(turn, 'leftRight').axis;
    // Ry(b) about y, spun a quarter turn about z: y goes to −x.
    expect(leftRight[0]).toBeCloseTo(-1, 12);
    expect(leftRight[1]).toBeCloseTo(0, 12);
    expect(leftRight[2]).toBeCloseTo(0, 12);
    const frontBack = foldRingFrame(turn, 'frontBack').axis;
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
      for (const ring of FOLD_RINGS) {
        const frame = foldRingFrame(turn, ring);
        const standing = standingRingFrame(turn, ring);
        for (const part of ['axis', 'u', 'w'] as const)
          expect(apart(frame[part], applyMat3(M, standing[part]))).toBeLessThanOrEqual(1e-15);
      }
    }
  });
});

describe('snap and wrap (L2, L3)', () => {
  it('rounds a ring’s angle to whole degrees, or its absolute angle to 15° with Shift', () => {
    expect(foldTurnSnap(22.4, false)).toBe(22);
    expect(foldTurnSnap(22.6, false)).toBe(23);
    expect(foldTurnSnap(22.6, true)).toBe(30);
    expect(foldTurnSnap(7.4, true)).toBe(0);
    expect(foldTurnSnap(-7.6, true)).toBe(-15);
    expect(foldTurnSnap(187, false)).toBe(-173);
  });

  it('wraps into (−180, 180]: a half turn is 180, and −0 is 0', () => {
    expect(foldTurnWrap(180)).toBe(180);
    expect(foldTurnWrap(-180)).toBe(180);
    expect(foldTurnWrap(540)).toBe(180);
    expect(foldTurnWrap(181)).toBe(-179);
    expect(foldTurnWrap(-181)).toBe(179);
    expect(Object.is(foldTurnWrap(-0), 0)).toBe(true);
    expect(Object.is(foldTurnWrap(-360), 0)).toBe(true);
  });

  it('keeps a typed angle to a millionth of a degree: 22.5 stays 22.5', () => {
    expect(foldTurnKept(22.5)).toBe(22.5);
    expect(foldTurnKept(12.34567891)).toBe(12.345679);
    expect(foldTurnKept(359.9999999)).toBe(0);
    expect(foldTurnKept(-179.9999999)).toBe(180);
  });

  it('keeps every angle as a file takes one, whatever wrapping it took', () => {
    const next = random(5);
    for (let i = 0; i < 2000; i += 1) {
      const kept = foldTurnKept((next() - 0.5) * 2000);
      expect(isFoldTurn3dAngle(kept), String(kept)).toBe(true);
    }
  });
});

describe('no turn (section 6)', () => {
  it('is no turn at or under 1e-7 rad from the identity', () => {
    expect(isFoldTurnNone(foldTurnMatrix(FOLD_TURN_NONE))).toBe(true);
    expect(isFoldTurnNone(rotationAbout([0, 1, 0], 0.9e-7))).toBe(true);
    expect(isFoldTurnNone(rotationAbout([0, 1, 0], 1.1e-7))).toBe(false);
    expect(foldTurnAngle(rotationAbout(normalize([1, 2, 3])!, 0.4))).toBeCloseTo(0.4, 12);
  });

  it('shows a pending turn as the fields’ turn after Set upright’s', () => {
    const upright = rotationAbout([1, 0, 0], 0.3);
    // Stages 1–4's spin 12, re-expressed in the table's angles (section 15).
    const turn = { frontBack: 0, leftRight: 12, spin: 0 };
    expectMat3Close(
      foldPendingRotation(turn, upright),
      multiplyMat3(foldTurnMatrix(turn), upright)
    );
    expectMat3Close(foldPendingRotation(turn, null), foldTurnMatrix(turn));
  });
});

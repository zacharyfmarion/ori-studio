/**
 * The Rotate tool's gimbal on a 3D state (`implementation-plans/fold-3d-hold-still.md`,
 * L1, section 5): the three angles a 3D turn is stored as (`FoldTurn3d`), the
 * rotation they make, the angles of a rotation, and the rings they are turned
 * by.
 *
 * Everything is in the display axes of the state turned — x right, y up, z
 * toward the eye at the front view — and in degrees where a person reads it:
 *
 *   G = Ry(spin) · Rz(−leftRight) · Rx(frontBack)
 *
 * Tilt front/back first, about the room's horizontal; then tilt left/right,
 * about the line of sight; then spin, about the vertical. Each is about the
 * room's fixed axes, so the rings nest as G is composed: spin is about y and
 * never moves, left/right is about y spun, and front/back is about x spun and
 * tilted. Turning a ring by δ turns the model by δ about that ring's axis, and
 * adds δ to that ring's angle and to no other.
 *
 * Pure.
 */
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import { applyMat3, cross, rotationAbout, type Vec3 } from '../../canvas/placed/foldPlacedCamera';
import { FOLD_ROTATE_DEGREES_BIG_STEP } from './rotateTool';

/** A ring of the gimbal: the angle of the turn it sets. */
export type FoldRing = keyof FoldTurn3d;

/** The rings, in the order the window lists their fields. */
export const FOLD_RINGS: readonly FoldRing[] = ['frontBack', 'leftRight', 'spin'];

/** No turn at all: what the fields read when the window opens. */
export const FOLD_TURN_NONE: FoldTurn3d = Object.freeze({ frontBack: 0, leftRight: 0, spin: 0 });

/** A turn this small, in radians, is none: nothing is recorded, and Apply waits (section 6). */
export const FOLD_TURN_NONE_RADIANS = 1e-7;

/** A stored angle's precision: a millionth of a degree, as a rotation's exact angle is kept. */
const KEPT = 1e6;

const DEGREE = Math.PI / 180;

/**
 * An angle in (−180, 180], the range a stored angle is in: a half turn is 180,
 * never −180, and −0 is 0.
 */
export function foldTurnWrap(degrees: number): number {
  let wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
  if (wrapped === -180) wrapped = 180;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * An angle as a file keeps it (`isFoldTurn3dAngle`): wrapped, then rounded to
 * a millionth of a degree. Rounded last, because wrapping adds float noise —
 * 192.345679 − 180 is not 12.345679 — that a file refuses as a newer build's.
 */
export function foldTurnKept(degrees: number): number {
  const kept = Math.round(foldTurnWrap(degrees) * KEPT) / KEPT;
  return kept === -180 ? 180 : kept === 0 ? 0 : kept;
}

/** A ring's angle under a drag: whole degrees, or a multiple of 15 with Shift (L3: the angle, not the sweep). */
export function foldTurnSnap(degrees: number, shift: boolean): number {
  const step = shift ? FOLD_ROTATE_DEGREES_BIG_STEP : 1;
  return foldTurnWrap(Math.round(degrees / step) * step);
}

/** G, the rotation a turn makes, in the display axes. */
export function foldTurnMatrix(turn: FoldTurn3d): Mat3 {
  return multiplyMat3(
    rotationAbout([0, 1, 0], turn.spin * DEGREE),
    multiplyMat3(
      rotationAbout([0, 0, 1], -turn.leftRight * DEGREE),
      rotationAbout([1, 0, 0], turn.frontBack * DEGREE)
    )
  );
}

/** Below this, cos(leftRight) is 0: the tilt is a quarter turn and front/back and spin turn about one axis. */
const LOCK = 1e-9;

/**
 * The angles of a rotation of the display axes: the inverse of
 * {@link foldTurnMatrix}, each kept as a file keeps it. At gimbal lock —
 * left/right a quarter turn either way — front/back and spin turn about the
 * same axis, and front/back is 0, spin taking the whole turn.
 */
export function foldTurnOf(rotation: Mat3): FoldTurn3d {
  const sinLeftRight = Math.max(-1, Math.min(1, -rotation[3]!));
  const leftRight = Math.asin(sinLeftRight);
  let frontBack: number;
  let spin: number;
  if (Math.abs(sinLeftRight) < 1 - LOCK) {
    // G[1][1] = cos b·cos a, G[1][2] = −cos b·sin a; G[0][0] = cos s·cos b, G[2][0] = −sin s·cos b.
    frontBack = Math.atan2(-rotation[5]!, rotation[4]!);
    spin = Math.atan2(-rotation[6]!, rotation[0]!);
  } else {
    // With front/back 0: G[0][2] = sin s, G[2][2] = cos s.
    frontBack = 0;
    spin = Math.atan2(rotation[2]!, rotation[8]!);
  }
  return {
    frontBack: foldTurnKept(frontBack / DEGREE),
    leftRight: foldTurnKept(leftRight / DEGREE),
    spin: foldTurnKept(spin / DEGREE),
  };
}

/** How far a rotation turns, in radians: its angle about its own axis. */
export function foldTurnAngle(rotation: Mat3): number {
  const trace = rotation[0]! + rotation[4]! + rotation[8]!;
  // Near no turn the trace is 3 to rounding, where acos is coarse: the skew part says how far instead.
  const skew = Math.hypot(
    rotation[7]! - rotation[5]!,
    rotation[2]! - rotation[6]!,
    rotation[3]! - rotation[1]!
  );
  return Math.atan2(skew, trace - 1);
}

/** Whether a rotation turns nothing a step would record (section 6: more than 1e-7 rad from the identity). */
export function isFoldTurnNone(rotation: Mat3): boolean {
  return foldTurnAngle(rotation) <= FOLD_TURN_NONE_RADIANS;
}

/** A turn with one ring's angle set, wrapped and kept. */
export function withFoldRing(turn: FoldTurn3d, ring: FoldRing, degrees: number): FoldTurn3d {
  return { ...turn, [ring]: foldTurnKept(degrees) };
}

/** Whether every angle of a turn is 0. */
export function isFoldTurnZero(turn: FoldTurn3d): boolean {
  return turn.frontBack === 0 && turn.leftRight === 0 && turn.spin === 0;
}

/**
 * A ring's plane, in the display axes: the axis it turns the model about,
 * right-handed for a growing angle, and two unit directions in its plane,
 * `w = axis × u`, so an angle measured `atan2(p·w, p·u)` grows as the ring's
 * angle does.
 */
export interface FoldRingFrame {
  axis: Vec3;
  u: Vec3;
  w: Vec3;
}

/** The ring's frame for a turn: spin's never moves, left/right's is spun, front/back's spun and tilted. */
export function foldRingFrame(turn: FoldTurn3d, ring: FoldRing): FoldRingFrame {
  const spun = rotationAbout([0, 1, 0], turn.spin * DEGREE);
  const frame = (axis: Vec3, u: Vec3): FoldRingFrame => ({ axis, u, w: cross(axis, u) });
  switch (ring) {
    case 'spin':
      return frame([0, 1, 0], [1, 0, 0]);
    case 'leftRight':
      // Rz(−b): a growing angle turns about −z, spun.
      return frame(applyMat3(spun, [0, 0, -1]), [0, 1, 0]);
    case 'frontBack': {
      const tilted = multiplyMat3(spun, rotationAbout([0, 0, 1], -turn.leftRight * DEGREE));
      return frame(applyMat3(tilted, [1, 0, 0]), applyMat3(tilted, [0, 0, -1]));
    }
  }
}

/** The rotation of a pending turn: the fields' turn T after Set upright's P (section 6), or T alone. */
export function foldPendingRotation(turn: FoldTurn3d, upright: Mat3 | null): Mat3 {
  const fields = foldTurnMatrix(turn);
  return upright ? multiplyMat3(fields, upright) : fields;
}

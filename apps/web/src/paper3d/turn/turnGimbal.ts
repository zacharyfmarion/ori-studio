/**
 * The gimbal a folded model is turned by in 3D (`implementation-plans/fold-3d-hold-still.md`,
 * L1, section 5): the three angles a 3D turn is stored as ({@link Turn3d}),
 * the rotation they make, the angles of a rotation, and the rings they are
 * turned by. Fold's Rotate tool turns a 3D state by it, and Pose's 3D view
 * turns a step's model by the same one: it moved here from Fold's
 * `foldTurnGimbal.ts` with no logic change, its names losing Fold's prefix
 * (`implementation-plans/pose-floor-rotation.md`, section 3, L16).
 *
 * Everything is in the table's axes, the display axes of the state turned as
 * main's frame lays its held face on the table (section 15): x to the right,
 * y away from you across the table, z up off it. Degrees are where a person
 * reads them:
 *
 *   G = Rz(spin) · Ry(leftRight) · Rx(frontBack)
 *
 * Tilt front/back first, about the table's left-to-right line, the top coming
 * toward you as it grows; then tilt left/right, about its front-to-back line,
 * the top going to the right; then spin, about the table's normal,
 * counterclockwise seen from above. Each is about the room's fixed axes, so
 * the rings nest as G is composed: spin is about z and never moves, left/right
 * is about y spun, and front/back is about x spun and tilted. Turning a ring
 * by δ turns the model by δ about that ring's axis, and adds δ to that ring's
 * angle and to no other.
 *
 * Stages 1–4 stood the held face up, facing you, and composed
 * G₁₋₄ = `Ry(spin) · Rz(−leftRight) · Rx(frontBack)` in those axes. The
 * table's are those turned by M = Rx(90°), so {@link turnMatrix} is
 * `M · G₁₋₄ · Mᵀ` of the same angles, and {@link turnOf} of G is the old
 * reading of `Mᵀ · G · M`. M is a signed permutation, so written out directly,
 * as here, each moves entries and flips signs and no more, and stage 2's
 * handling of the lock carries over (the tests pin both). A turn saved by a
 * stage 1–4 build is read in these axes, not converted (L35).
 *
 * Pure.
 */
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import { applyMat3, cross, rotationAbout, type Vec3 } from '../roomCamera';

/**
 * A 3D turn of the model as it is seen, in degrees, each more than −180 and
 * at most 180, kept to a millionth ({@link turnKept}). Fold stores one as a
 * `rotate-3d` step, whose `FoldTurn3d` is this type.
 */
export interface Turn3d {
  /** About the screen's horizontal: + tips the top toward the viewer. */
  frontBack: number;
  /** About the line of sight: + tips the top to the right, clockwise on screen. */
  leftRight: number;
  /** About the vertical: + turns the model counterclockwise, seen from above. */
  spin: number;
}

/** A ring of the gimbal: the angle of the turn it sets. */
export type TurnRing = keyof Turn3d;

/** The rings, in the order the window lists their fields. */
export const TURN_RINGS: readonly TurnRing[] = ['frontBack', 'leftRight', 'spin'];

/** No turn at all: what the fields read when the window opens. */
export const TURN_NONE: Turn3d = Object.freeze({ frontBack: 0, leftRight: 0, spin: 0 });

/** A turn this small, in radians, is none: nothing is recorded, and Apply waits (section 6). */
export const TURN_NONE_RADIANS = 1e-7;

/** How far an angle field's arrows and its − / + step it: a degree (L18). */
export const TURN_DEGREES_STEP = 1;

/**
 * How far they step it with Shift held, and what Shift snaps a ring's angle
 * to on a 3D state: a twenty-fourth of a turn (L2, L3, L18).
 */
export const TURN_DEGREES_BIG_STEP = 15;

/** A stored angle's precision: a millionth of a degree, as a rotation's exact angle is kept. */
const KEPT = 1e6;

const DEGREE = Math.PI / 180;

/**
 * An angle in (−180, 180], the range a stored angle is in: a half turn is 180,
 * never −180, and −0 is 0.
 */
export function turnWrap(degrees: number): number {
  let wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
  if (wrapped === -180) wrapped = 180;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * An angle as a file keeps it (`isFoldTurn3dAngle`): wrapped, then rounded to
 * a millionth of a degree. Rounded last, because wrapping adds float noise —
 * 192.345679 − 180 is not 12.345679 — that a file refuses as a newer build's.
 */
export function turnKept(degrees: number): number {
  const kept = Math.round(turnWrap(degrees) * KEPT) / KEPT;
  return kept === -180 ? 180 : kept === 0 ? 0 : kept;
}

/** A ring's angle under a drag: whole degrees, or a multiple of 15 with Shift (L3: the angle, not the sweep). */
export function turnSnap(degrees: number, shift: boolean): number {
  const step = shift ? TURN_DEGREES_BIG_STEP : 1;
  return turnWrap(Math.round(degrees / step) * step);
}

/** G, the rotation a turn makes, in the table's axes. */
export function turnMatrix(turn: Turn3d): Mat3 {
  return multiplyMat3(
    rotationAbout([0, 0, 1], turn.spin * DEGREE),
    multiplyMat3(
      rotationAbout([0, 1, 0], turn.leftRight * DEGREE),
      rotationAbout([1, 0, 0], turn.frontBack * DEGREE)
    )
  );
}

/**
 * At or below this, cos(leftRight) is 0: the tilt is a quarter turn, and
 * front/back and spin turn about one axis. Only a quarter turn itself: a typed
 * left/right a millionth of a degree short of one has cos 1.7e-8, and keeps
 * its front/back.
 */
const LOCK = 1e-12;

/**
 * The angles of a rotation of the table's axes: the inverse of
 * {@link turnMatrix}, each kept as a file keeps it. At gimbal lock —
 * left/right a quarter turn either way — front/back and spin turn about the
 * same axis, and front/back is 0, spin taking the whole turn.
 *
 * Left/right is read from its cosine and sine both, as asin is coarse near a
 * quarter turn. Spin is read from what is left once front/back and left/right
 * are undone: near the lock front/back comes from entries as small as
 * cos(leftRight), so coarsely, and a spin read this way takes up its error,
 * so the three angles still make the rotation.
 */
export function turnOf(rotation: Mat3): Turn3d {
  // G's bottom row: −sin b, cos b·sin a, cos b·cos a.
  const cosLeftRight = Math.hypot(rotation[7]!, rotation[8]!);
  const leftRight = Math.atan2(-rotation[6]!, cosLeftRight);
  const frontBack = cosLeftRight > LOCK ? Math.atan2(rotation[7]!, rotation[8]!) : 0;
  // Rz(spin) = G·Rx(−frontBack)·Ry(−leftRight).
  const spun = multiplyMat3(
    rotation,
    multiplyMat3(rotationAbout([1, 0, 0], -frontBack), rotationAbout([0, 1, 0], -leftRight))
  );
  const spin = Math.atan2(spun[3]! - spun[1]!, spun[0]! + spun[4]!);
  return {
    frontBack: turnKept(frontBack / DEGREE),
    leftRight: turnKept(leftRight / DEGREE),
    spin: turnKept(spin / DEGREE),
  };
}

/** How far a rotation turns, in radians: its angle about its own axis. */
export function turnAngle(rotation: Mat3): number {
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
export function isTurnNone(rotation: Mat3): boolean {
  return turnAngle(rotation) <= TURN_NONE_RADIANS;
}

/** A turn with one ring's angle set, wrapped and kept. */
export function withTurnRing(turn: Turn3d, ring: TurnRing, degrees: number): Turn3d {
  return { ...turn, [ring]: turnKept(degrees) };
}

/** Whether every angle of a turn is 0. */
export function isTurnZero(turn: Turn3d): boolean {
  return turn.frontBack === 0 && turn.leftRight === 0 && turn.spin === 0;
}

/**
 * A ring's plane, in the table's axes: the axis it turns the model about,
 * right-handed for a growing angle, and two unit directions in its plane,
 * `w = axis × u`, so an angle measured `atan2(p·w, p·u)` grows as the ring's
 * angle does.
 */
export interface TurnRingFrame {
  axis: Vec3;
  u: Vec3;
  w: Vec3;
}

/**
 * The ring's frame for a turn: spin's never moves, left/right's is spun,
 * front/back's spun and tilted. Each is stage 1–4's frame turned by M.
 */
export function turnRingFrame(turn: Turn3d, ring: TurnRing): TurnRingFrame {
  const spun = rotationAbout([0, 0, 1], turn.spin * DEGREE);
  const frame = (axis: Vec3, u: Vec3): TurnRingFrame => ({ axis, u, w: cross(axis, u) });
  switch (ring) {
    case 'spin':
      return frame([0, 0, 1], [1, 0, 0]);
    case 'leftRight':
      // Ry(b), spun: the top, z, goes to the right as the angle grows.
      return frame(applyMat3(spun, [0, 1, 0]), [0, 0, 1]);
    case 'frontBack': {
      const tilted = multiplyMat3(spun, rotationAbout([0, 1, 0], turn.leftRight * DEGREE));
      return frame(applyMat3(tilted, [1, 0, 0]), applyMat3(tilted, [0, 1, 0]));
    }
  }
}

/** The rotation of a pending turn: the fields' turn T after Set upright's P (section 6), or T alone. */
export function pendingTurnRotation(turn: Turn3d, upright: Mat3 | null): Mat3 {
  const fields = turnMatrix(turn);
  return upright ? multiplyMat3(fields, upright) : fields;
}

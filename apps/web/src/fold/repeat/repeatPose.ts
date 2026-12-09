/**
 * The isometries Repeat composes (`implementation-plans/fold-3d-repeat.md`,
 * §2, "Pose helpers in today's operation order"): the plane's — the sheet's,
 * and flat paper's model maps (`FoldIsometry`) — and space's (`RepeatPose`),
 * which a 3D state's faces need.
 *
 * A pose is `x ↦ r x + t`, written as three rows of `[linear | translation]`:
 * the plane isometry's two rows with z added. A face's pose takes its sheet
 * points, at z = 0, into the model frame, and is a rotation; the frame Repeat
 * reads between two states for a sheet reflection is a reflection of space.
 *
 * Flat paper's poses embed its plane isometries (`embedPose`), and every
 * helper here does to them what the plane helpers do, in their order, so a
 * flat state read as poses gives the plane helpers' numbers to the last bit,
 * zero signs included (`repeatPose.test.ts` holds them to it with `Object.is`):
 *
 * - each sum is the plane helper's, grouped as it groups it, and the z term
 *   comes last;
 * - a z term that is zero is not added at all: `−0 + 0` is `+0`, so adding
 *   one would turn a flat pose's `−0` into `+0`;
 * - the inverse is the transpose, its translation grouped as
 *   `invertIsometry` groups it;
 * - a distance is `Math.hypot(Math.hypot(dx, dy), dz)`: a zero third argument
 *   to one `Math.hypot` changes the last bit of a few percent of its answers,
 *   while a second call on a zero changes none.
 *
 * Pure: no engine, no store.
 */
import type { Point } from '../../lib/geometry';
import type { FoldRigidMotion, FoldVec3 } from '../engine/foldEngineSpatialWire';
import type { FoldIsometry } from '../engine/foldEngineWire';

/** `a ∘ b` in the plane: `b` first. */
export function compose(a: FoldIsometry, b: FoldIsometry): FoldIsometry {
  return [
    a[0] * b[0] + a[1] * b[3],
    a[0] * b[1] + a[1] * b[4],
    a[0] * b[2] + a[1] * b[5] + a[2],
    a[3] * b[0] + a[4] * b[3],
    a[3] * b[1] + a[4] * b[4],
    a[3] * b[2] + a[4] * b[5] + a[5],
  ];
}

/** Whether a plane isometry turns the paper over: a reflection in the plane, not a turn or a slide. */
export const turnsOver = (m: FoldIsometry): boolean => m[0] * m[4] - m[1] * m[3] < 0;

/** `x ↦ r x + t` in the model frame, row by row: `[r00, r01, r02, t0, r10, r11, r12, t1, r20, r21, r22, t2]`. */
export type RepeatPose = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY_POSE: RepeatPose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

/** `sum + term`, where a zero term adds nothing — not even its sign. */
const plus = (sum: number, term: number): number => (term === 0 ? sum : sum + term);

/**
 * A face's pose from its model map, as the engine embeds one (`Pose::embed`):
 * a face that shows its back is turned over about a line on the table, so its
 * z row is −1. Every entry is copied, none computed.
 */
export function embedPose(m: FoldIsometry): RepeatPose {
  return [m[0], m[1], 0, m[2], m[3], m[4], 0, m[5], 0, 0, turnsOver(m) ? -1 : 1, 0];
}

/** A map of the sheet as a map of space that keeps z: a sheet reflection's is a reflection of space. */
export function liftSheetMap(m: FoldIsometry): RepeatPose {
  return [m[0], m[1], 0, m[2], m[3], m[4], 0, m[5], 0, 0, 1, 0];
}

/** `a ∘ b`: `b` first. */
export function composePose(a: RepeatPose, b: RepeatPose): RepeatPose {
  return [
    plus(a[0] * b[0] + a[1] * b[4], a[2] * b[8]),
    plus(a[0] * b[1] + a[1] * b[5], a[2] * b[9]),
    plus(a[0] * b[2] + a[1] * b[6], a[2] * b[10]),
    plus(a[0] * b[3] + a[1] * b[7] + a[3], a[2] * b[11]),
    plus(a[4] * b[0] + a[5] * b[4], a[6] * b[8]),
    plus(a[4] * b[1] + a[5] * b[5], a[6] * b[9]),
    plus(a[4] * b[2] + a[5] * b[6], a[6] * b[10]),
    plus(a[4] * b[3] + a[5] * b[7] + a[7], a[6] * b[11]),
    plus(a[8] * b[0] + a[9] * b[4], a[10] * b[8]),
    plus(a[8] * b[1] + a[9] * b[5], a[10] * b[9]),
    plus(a[8] * b[2] + a[9] * b[6], a[10] * b[10]),
    plus(a[8] * b[3] + a[9] * b[7] + a[11], a[10] * b[11]),
  ];
}

/** The inverse: the linear part's transpose, the translation grouped as `invertIsometry` groups it. */
export function invertPose(a: RepeatPose): RepeatPose {
  return [
    a[0],
    a[4],
    a[8],
    -plus(a[0] * a[3] + a[4] * a[7], a[8] * a[11]),
    a[1],
    a[5],
    a[9],
    -plus(a[1] * a[3] + a[5] * a[7], a[9] * a[11]),
    a[2],
    a[6],
    a[10],
    -plus(a[2] * a[3] + a[6] * a[7], a[10] * a[11]),
  ];
}

/** Where a pose puts a sheet point (at z = 0). */
export function placePoint(p: RepeatPose, { x, y }: Point): FoldVec3 {
  return [p[0] * x + p[1] * y + p[3], p[4] * x + p[5] * y + p[7], p[8] * x + p[9] * y + p[11]];
}

/** How far apart two poses put a sheet point. */
export function placedApart(a: RepeatPose, b: RepeatPose, point: Point): number {
  const [ax, ay, az] = placePoint(a, point);
  const [bx, by, bz] = placePoint(b, point);
  return Math.hypot(Math.hypot(ax - bx, ay - by), az - bz);
}

/**
 * Whether a motion turns the table over: takes the table's up, +z, below
 * it. That is the sign of the motion's tilt, `r22`, and nothing else.
 *
 * Only for flat paper, every face lying on the table, is it whether the
 * motion turns the paper over: a reflection's frame, or paper turned about
 * a line on the table. Off the table it says nothing of the paper:
 *
 * - a wall standing on the table, turned over about a vertical line, turns
 *   over without turning the table;
 * - the mirror between a half on the table and a half raised 120° about the
 *   axis takes the table's up below it (`r22` = −½), yet it is tilted, not
 *   behind (`implementation-plans/fold-3d-repeat.md`, R5).
 *
 * So a mirror's side is read from where it takes +z, all of it
 * (`repeatGeometry.ts`, `mirrorSide`), and the held gauge reads the paper's
 * own tilt, `n·(R n)` ({@link paperTilt}), which on flat paper is this test.
 */
export const turnsTableOver = (m: RepeatPose): boolean => m[10] < 0;

/** Where a pose's linear part takes +z: a face's front, for a face's pose. */
export const frontOf = (p: RepeatPose): FoldVec3 => [p[2], p[6], p[10]];

/** `a·b`. */
export const dot = (a: FoldVec3, b: FoldVec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where a motion's linear part takes direction `v`: a direction, such as an eye's, carried with the model frame. */
export function turnVector(motion: RepeatPose, [x, y, z]: FoldVec3): FoldVec3 {
  return [
    motion[0] * x + motion[1] * y + motion[2] * z,
    motion[4] * x + motion[5] * y + motion[6] * z,
    motion[8] * x + motion[9] * y + motion[10] * z,
  ];
}

/**
 * How far a motion tilts paper whose front looks along `normal`: `n·(R n)`,
 * 1 for paper the motion keeps facing the way it faced, −1 for paper it
 * turns over, and between for paper it stands up. On flat paper, `normal`
 * ±z and the motion keeping the table, it is exactly `r22`: ±1, its sign
 * whether the motion turns the table over ({@link turnsTableOver}).
 */
export function paperTilt(motion: RepeatPose, normal: FoldVec3): number {
  return dot(normal, turnVector(motion, normal));
}

/** A rigid motion as the engine sends one (a re-base, a face's pose), as a pose: its rows, each with its translation. */
export function poseOfMotion({ r, t }: FoldRigidMotion): RepeatPose {
  return [
    r[0][0],
    r[0][1],
    r[0][2],
    t[0],
    r[1][0],
    r[1][1],
    r[1][2],
    t[1],
    r[2][0],
    r[2][1],
    r[2][2],
    t[2],
  ];
}

/**
 * The model frame a step lands in, as a motion out of its run's first frame
 * (D5; `implementation-plans/fold-3d-repeat.md`, R11): `from`, the frame of
 * the state it was folded from, moved on by the step's re-base; `from`
 * itself, the very object, where it reports none. Out of the first frame,
 * the identity, it is the re-base, to the bit.
 */
export function frameAfter(from: RepeatPose, rebase: FoldRigidMotion | undefined): RepeatPose {
  if (!rebase) return from;
  const moved = poseOfMotion(rebase);
  return from === IDENTITY_POSE ? moved : composePose(moved, from);
}

/** A pose as the engine's rigid motion: the inverse of {@link poseOfMotion}. */
export function motionOfPose(p: RepeatPose): FoldRigidMotion {
  return {
    r: [
      [p[0], p[1], p[2]],
      [p[4], p[5], p[6]],
      [p[8], p[9], p[10]],
    ],
    t: [p[3], p[7], p[11]],
  };
}

/**
 * The plane isometry of a pose that keeps the line of sight, z, to within
 * `tolerance` — takes +z to ±z, whatever it does to the height — or null
 * for one that tilts it. What a view operation (a turn over, a rotation) is
 * read through: it turns the view about the line of sight, which only such
 * a pose keeps (`implementation-plans/fold-3d-repeat.md`, R13).
 */
export function poseAlongSight(p: RepeatPose, tolerance: number): FoldIsometry | null {
  const keeps =
    Math.abs(p[2]) < tolerance &&
    Math.abs(p[6]) < tolerance &&
    Math.abs(p[8]) < tolerance &&
    Math.abs(p[9]) < tolerance &&
    Math.abs(Math.abs(p[10]) - 1) < tolerance;
  return keeps ? [p[0], p[1], p[3], p[4], p[5], p[7]] : null;
}

/**
 * The plane isometry of a pose that keeps the table — the table onto itself,
 * z neither tilted nor moved — or null for one that does not. For a flat
 * pose, its plane entries as they are.
 */
export function poseOnTable(p: RepeatPose): FoldIsometry | null {
  const keeps =
    p[2] === 0 && p[6] === 0 && p[8] === 0 && p[9] === 0 && p[11] === 0 && Math.abs(p[10]) === 1;
  return keeps ? [p[0], p[1], p[3], p[4], p[5], p[7]] : null;
}

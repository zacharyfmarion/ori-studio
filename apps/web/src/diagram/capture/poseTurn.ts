/**
 * The turn of a step's model in Pose's 3D view
 * (`implementation-plans/pose-floor-rotation.md`, section 6, L6, L11, L12,
 * L13): Fold's gimbal (`turnGimbal.ts`), read from and written to the orient
 * of the step's camera, which is where a turn is stored (L1).
 *
 * - **The frame.** The worker draws a camera as `C·orient`, `C` its yaw and
 *   pitch (any roll is in the orient, `withRollAbsorbed`). The room the rings
 *   and the floor are drawn in is `C·FACE_ONᵀ` (`roomRotation`), so the model
 *   lies in the room at `FACE_ON·orient`. A turn `G` of the table's axes,
 *   measured from the count's zero `zero` (L6), is the orient
 *   `FACE_ONᵀ·G·FACE_ON·zero` ({@link poseTurnOrient}), and the turn an orient
 *   shows is `G` read back ({@link poseTurnOf}).
 * - **The count's zero (L6, L13)** is the pose the model had when the count
 *   started, as Fold's window counts from the pose it opened on: when Turn
 *   Model came on, another step opened, Set Upright ran, or the step's camera
 *   came back to its rest pose (Reset, View From Above). The rest pose is no
 *   orient on an Edit-linked step, where the held face's plane is the table,
 *   and its state's home orient on a Fold step.
 * - **A zero turn is the zero itself (L11):** the rest pose's own numbers
 *   when the zero is the rest pose (no orient on an Edit-linked step), the
 *   stored camera's own when it is that camera's pose ({@link poseTurnZero});
 *   never a product that differs from them in the last bit, which a default
 *   camera's test would take for a pose that moved, and Reset would stay lit.
 *   A turn whose angles come round to no turn at all (180° on every ring) is
 *   one too (`isTurnNone`).
 * - **The memo (L12): what the fields read at each pose.** The gimbal reads
 *   left/right only in [−90°, 90°] (`turnOf`), so a turn set past it reads
 *   back as another three angles of the same rotation; and once the zero has
 *   moved, an orient alone no longer says what the fields read at it. So each
 *   pose the fields show is kept with its angles and the zero then
 *   ({@link PoseTurnMemo}), matched by its orient to 1e-9: the pose on screen
 *   keeps its angles while the orient is still its own, and an undo or a redo
 *   reads a stored camera's angles again ({@link poseTurnRead}).
 *
 * Pure.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import { FACE_ON, IDENTITY } from '../../paper3d/roomCamera';
import {
  isTurnNone,
  TURN_NONE,
  turnMatrix,
  turnOf,
  type Turn3d,
} from '../../paper3d/turn/turnGimbal';

const FACE_ON_T = transposeMat3(FACE_ON);

/** How far apart two orients' entries may be and still be one orient: the memo's match (L12). */
const SAME_ORIENT = 1e-9;

/** The orient that shows `turn` from the zero `zero`: `zero` itself for a zero turn (L11). */
export function poseTurnOrient(turn: Turn3d, zero: Mat3 | undefined): Mat3 | undefined {
  const table = turnMatrix(turn);
  if (isTurnNone(table)) return zero;
  const turned = multiplyMat3(FACE_ON_T, multiplyMat3(table, FACE_ON));
  return zero ? multiplyMat3(turned, zero) : turned;
}

/** The turn an orient shows from the zero `zero`, each angle kept as a stored turn is (`turnOf`). */
export function poseTurnOf(orient: Mat3 | undefined, zero: Mat3 | undefined): Turn3d {
  const fromZero = multiplyMat3(orient ?? IDENTITY, transposeMat3(zero ?? IDENTITY));
  return turnOf(multiplyMat3(FACE_ON, multiplyMat3(fromZero, FACE_ON_T)));
}

/** Whether two orients are one, each entry to 1e-9: no orient is the identity. */
export function samePoseOrient(a: Mat3 | undefined, b: Mat3 | undefined): boolean {
  const left = a ?? IDENTITY;
  const right = b ?? IDENTITY;
  for (let k = 0; k < 9; k += 1) if (Math.abs(left[k]! - right[k]!) > SAME_ORIENT) return false;
  return true;
}

/**
 * A pose the fields showed (L12): its orient, the angles they read there, the
 * zero they counted from, and whether it was the step's stored camera, which
 * an undo or a redo can bring back.
 */
export interface PoseTurnMemo {
  readonly orient: Mat3 | undefined;
  readonly turn: Turn3d;
  readonly zero: Mat3 | undefined;
  readonly stored: boolean;
}

/** How many of a step's poses the memo keeps: as many as the undo history holds steps. */
export const POSE_TURN_MEMO_SIZE = 100;

/** Where the step's camera stands, for a reading: its rest pose, its stored camera's orient, and whether the view shows that camera. */
export interface PoseTurnStep {
  rest: Mat3 | undefined;
  stored: Mat3 | undefined;
  atStored: boolean;
}

/**
 * The zero of a count started at `orient` (L11): the rest pose itself, or the
 * stored camera's own orient, when `orient` is either to 1e-9; `orient`
 * otherwise. A turn back to 0 then writes that camera exactly.
 */
export function poseTurnZero(
  orient: Mat3 | undefined,
  rest: Mat3 | undefined,
  stored: Mat3 | undefined
): Mat3 | undefined {
  if (samePoseOrient(orient, rest)) return rest;
  if (samePoseOrient(orient, stored)) return stored;
  return orient;
}

/** The count started at `orient` (L13): 0 there, the rings level. */
export function poseTurnStart(orient: Mat3 | undefined, step: PoseTurnStep): PoseTurnMemo {
  return {
    orient,
    turn: TURN_NONE,
    zero: poseTurnZero(orient, step.rest, step.stored),
    stored: step.atStored,
  };
}

/**
 * What the fields read at `orient` (L12, L13), from `memo`: the poses they
 * showed, newest first, the pose on screen first.
 *
 * - The pose on screen's own reading, while the orient is still its own: an
 *   orbit, the view cube's Top, the Other Side, a capture's echo.
 * - Nothing read yet: the count starts there.
 * - The step's stored camera, come from outside the view: Reset or View From
 *   Above bring the rest pose, which reads 0; an undo or a redo brings a pose
 *   the fields read before, with those angles and that zero, or one they never
 *   showed, where the count starts.
 * - Otherwise the view's own hand moved the orient (a roll): read from the
 *   zero.
 */
export function poseTurnRead(
  memo: readonly PoseTurnMemo[],
  orient: Mat3 | undefined,
  step: PoseTurnStep
): PoseTurnMemo {
  const head = memo[0];
  if (head && samePoseOrient(head.orient, orient))
    return step.atStored && !head.stored ? { ...head, stored: true } : head;
  if (!head) return poseTurnStart(orient, step);
  if (step.atStored) {
    if (samePoseOrient(orient, step.rest)) return poseTurnStart(orient, step);
    const before = memo.find((was) => samePoseOrient(was.orient, orient));
    return before ? { ...before, stored: true } : poseTurnStart(orient, step);
  }
  return { orient, turn: poseTurnOf(orient, head.zero), zero: head.zero, stored: false };
}

/**
 * `memo` with `read` first, as the pose on screen: a head that was never the
 * stored camera gives way to it, any older reading of its orient goes, and
 * {@link POSE_TURN_MEMO_SIZE} are kept. The same memo for the reading it has.
 */
export function withPoseTurnRead(
  memo: readonly PoseTurnMemo[],
  read: PoseTurnMemo
): readonly PoseTurnMemo[] {
  const head = memo[0];
  if (head === read) return memo;
  const kept = head && !head.stored ? memo.slice(1) : memo;
  return [read, ...kept.filter((was) => !samePoseOrient(was.orient, read.orient))].slice(
    0,
    POSE_TURN_MEMO_SIZE
  );
}

/** What set a turn of the model: a ring dragged, or a field committed. */
export type PoseTurnInput = 'rings' | 'fields';

/**
 * What turned the model since its camera was last stored, with `input` too:
 * `turn_model`'s `input` (L14), `mixed` once both have.
 */
export function withTurnInput(
  was: DiagramTurnModelInput | undefined,
  input: PoseTurnInput
): DiagramTurnModelInput {
  return was === undefined || was === input ? input : 'mixed';
}

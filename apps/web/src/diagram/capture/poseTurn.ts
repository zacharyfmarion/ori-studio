/**
 * The turn of a step's model in Pose's 3D view
 * (`implementation-plans/pose-floor-rotation.md`, section 6, L6, L11, L12):
 * Fold's gimbal (`turnGimbal.ts`), read from and written to the orient of the
 * step's camera, which is where a turn is stored (L1).
 *
 * - **The frame.** The worker draws a camera as `C·orient`, `C` its yaw and
 *   pitch (any roll is in the orient, `withRollAbsorbed`). The room the rings
 *   and the floor are drawn in is `C·FACE_ONᵀ` (`roomRotation`), so the model
 *   lies in the room at `FACE_ON·orient`. A turn `G` of the table's axes,
 *   measured from the step's rest pose (L6), is the orient
 *   `FACE_ONᵀ·G·FACE_ON·rest` ({@link poseTurnOrient}), and the turn an orient
 *   shows is `G` read back ({@link poseTurnOf}). The rest pose is no orient on
 *   an Edit-linked step, where the held face's plane is the table, and its
 *   state's home orient on a Fold step.
 * - **A zero turn is the rest pose itself (L11):** no orient on an
 *   Edit-linked step, the home orient's own numbers on a Fold step; never a
 *   product that differs from them in the last bit, which a default camera's
 *   test would take for a pose that moved, and Reset would stay lit. A turn
 *   whose angles come round to no turn at all (180° on every ring) is one too
 *   (`isTurnNone`).
 * - **The angles last set (L12).** The gimbal reads left/right only in
 *   [−90°, 90°] (`turnOf`), so a turn set past it reads back as another three
 *   angles of the same rotation. The angles set are kept while the orient is
 *   still the one they make, to 1e-9 ({@link poseTurnShown}); any other orient
 *   reads them again.
 *
 * Pure.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import { FACE_ON, IDENTITY } from '../../paper3d/roomCamera';
import { isTurnNone, turnMatrix, turnOf, type Turn3d } from '../../paper3d/turn/turnGimbal';

const FACE_ON_T = transposeMat3(FACE_ON);

/** How far apart two orients' entries may be and still be one orient: the memo's match (L12). */
const SAME_ORIENT = 1e-9;

/** The orient that shows `turn` from the rest pose `rest`: `rest` itself for a zero turn (L11). */
export function poseTurnOrient(turn: Turn3d, rest: Mat3 | undefined): Mat3 | undefined {
  const table = turnMatrix(turn);
  if (isTurnNone(table)) return rest;
  const turned = multiplyMat3(FACE_ON_T, multiplyMat3(table, FACE_ON));
  return rest ? multiplyMat3(turned, rest) : turned;
}

/** The turn an orient shows from the rest pose `rest`, each angle kept as a stored turn is (`turnOf`). */
export function poseTurnOf(orient: Mat3 | undefined, rest: Mat3 | undefined): Turn3d {
  const fromRest = multiplyMat3(orient ?? IDENTITY, transposeMat3(rest ?? IDENTITY));
  return turnOf(multiplyMat3(FACE_ON, multiplyMat3(fromRest, FACE_ON_T)));
}

/** Whether two orients are one, each entry to 1e-9: no orient is the identity. */
export function samePoseOrient(a: Mat3 | undefined, b: Mat3 | undefined): boolean {
  const left = a ?? IDENTITY;
  const right = b ?? IDENTITY;
  for (let k = 0; k < 9; k += 1) if (Math.abs(left[k]! - right[k]!) > SAME_ORIENT) return false;
  return true;
}

/**
 * The turn an orient shows from `rest`, as the rings and the fields say it:
 * `memo`, the angles last set, while the orient is still the one they make
 * (L12); otherwise the angles read from the orient.
 */
export function poseTurnShown(
  orient: Mat3 | undefined,
  rest: Mat3 | undefined,
  memo: Turn3d | null
): Turn3d {
  return memo && samePoseOrient(poseTurnOrient(memo, rest), orient)
    ? memo
    : poseTurnOf(orient, rest);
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

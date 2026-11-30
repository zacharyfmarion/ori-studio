/**
 * A fold the tools make that leaves the model flat but off the table
 * (`implementation-plans/fold-3d-folds.md`, D5, "As built (#712)"): the
 * engine re-bases the frame onto the plane of the paper that stayed still,
 * and needs `up` to know which side of it faces the viewer — the side that
 * faced the camera when the step was made, which replay has no camera to
 * tell. The tools leave `up` unsent, so such a fold is refused `needs_up`,
 * and asked once more with `up` set to the side of the first pick's face
 * the eye saw (`FoldPickPlaced.seen`).
 *
 * Pure.
 */
import type { FoldOp, FoldPaperSide } from '../document/foldSequenceDocument';
import type { FoldRefused } from './refusalNotice';

/**
 * The side to send as `up` when `op` was refused for want of one: a valley or
 * mountain that names its reference face (`on`), sent with no `up`, refused
 * `needs_up`, its first pick's side known. Null when there is nothing to
 * retry — another refusal, or an op that already says its `up`.
 */
export function needsUpRetry(op: FoldOp, refused: FoldRefused | null, seen: FoldPaperSide | undefined): FoldPaperSide | null {
  if (refused?.refusal.code !== 'needs_up' || seen === undefined) return null;
  if (op.kind !== 'valley' && op.kind !== 'mountain') return null;
  return op.on !== undefined && op.up === undefined ? seen : null;
}

/** `op` with its `up`: a valley's or a mountain's; any other op as it is. */
export function withFoldUp(op: FoldOp, up: FoldPaperSide): FoldOp {
  return op.kind === 'valley' || op.kind === 'mountain' ? { ...op, up } : op;
}

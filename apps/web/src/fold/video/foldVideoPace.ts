/**
 * How long each fold of a step plays (`FoldVideoStep.folds`), in milliseconds
 * at normal speed: the more paper moves at once, the longer it takes to follow.
 */
import type { FoldOp, FoldOpKind } from '../document/foldSequenceDocument';
import { FOLD_VIDEO_BETWEEN_MS } from './foldVideoPlan';

const LENGTHS: Record<Exclude<FoldOpKind, 'precrease' | 'repeat'>, number> = {
  valley: 1050,
  mountain: 1050,
  unfold: 1050,
  refold: 1050,
  pleat: 1500,
  crimp: 1500,
  tuck: 1500,
  swivel: 1500,
  squash: 1900,
  petal: 1900,
  'rabbit-ear': 1900,
  'inside-reverse': 2600,
  'outside-reverse': 2600,
  'open-sink': 1600,
  'closed-sink': 1600,
  unsink: 1600,
  collapse: 1600,
  'unfold-to': 1600,
  turn: 1400,
  rotate: 1400,
  'rotate-3d': 1400,
  'cp-jump': 600,
  'adjust-order': 600,
};

/** There, and back; quicker where only part of the line is creased, which leaves less to see. */
const PRECREASE = [950, 950];
const PARTIAL_PRECREASE = [750, 750];

/** The longest a Repeat's folds play, with the gaps between them. */
const REPEAT_MS = 4000;
/** The least of its own length a fold is quickened to: less is a flicker, so a Repeat of more than a dozen folds plays longer. */
const QUICKEST = 0.15;

/** One length for each leg of the motion the engine gives `op` (`FoldEngineMotionCalls.motion`), in its order. */
export function foldVideoPace(op: FoldOp): readonly number[] {
  return op.kind === 'repeat' ? quickened(ownLengths(op)) : ownLengths(op);
}

function ownLengths(op: FoldOp): readonly number[] {
  if (op.kind === 'repeat') return op.steps.flatMap((entry) => ownLengths(entry.op));
  if (op.kind === 'precrease') return op.extent ? PARTIAL_PRECREASE : PRECREASE;
  return [LENGTHS[op.kind]];
}

function quickened(lengths: readonly number[]): readonly number[] {
  const room = REPEAT_MS - FOLD_VIDEO_BETWEEN_MS * (lengths.length - 1);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const share = Math.min(1, Math.max(QUICKEST, room / total));
  return lengths.map((length) => length * share);
}

/**
 * What a step plays, one thing at a time, and how long each of it takes
 * (`FoldVideoStep.folds`), in milliseconds at normal speed: the more paper
 * moves at once, the longer it takes to follow.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { foldHomeRotation } from '../canvas/placed/foldPlacedCamera';
import { foldFrameMotionOf, isSameFoldRotation } from '../canvas/placed/foldPlacedViews';
import type { FoldOp, FoldOpKind } from '../document/foldSequenceDocument';
import type { FoldMotionLeg } from '../engine/foldEngineMotionWire';
import type { FoldView } from '../engine/foldEngineWire';
import type { FoldVideoStep, FoldVideoStepRead } from './foldVideo';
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
  collapse: 1900,
  'unfold-to': 1600,
  turn: 1400,
  rotate: 1400,
  'rotate-3d': 1400,
  'cp-jump': 1900,
  'adjust-order': 1050,
};

/** There, and back; quicker where only part of the line is creased, which leaves less to see. */
const PRECREASE = [950, 950];
const PARTIAL_PRECREASE = [750, 750];

/** The least a fold that cuts to its result plays: with no motion to show what changed, it takes a while to find. */
const CUT_MS = 2200;
/** The same for the folds of a precrease, which are seen there and back. */
const PRECREASE_CUT_MS = 1500;

/** The longest a Repeat's folds play, with the gaps between them. */
const REPEAT_MS = 4000;
/** The least of its own length a fold is quickened to: less is a flicker, so a Repeat of more than a dozen folds plays longer. */
const QUICKEST = 0.15;

/** One length for each leg of the motion the engine gives `op` (`FoldEngineMotionCalls.motion`), in its order, as if all of them moved. */
export function foldVideoPace(op: FoldOp): readonly number[] {
  const lengths = ownLengths(op);
  return op.kind === 'repeat' ? quickened(lengths) : lengths;
}

/** The motion the engine gives `op` as the video plays it, once it is known which of its legs jump to their result and which turn the model too. */
export function foldVideoFolds(
  op: FoldOp,
  legs: readonly FoldMotionLeg[]
): Pick<FoldVideoStepRead, 'legs'> & Pick<FoldVideoStep, 'folds'> {
  const own = ownLengths(op);
  if (own.length !== legs.length)
    throw new RangeError(`A ${op.kind} has ${legs.length} motions, and time for ${own.length}`);
  const least = op.kind === 'precrease' ? PRECREASE_CUT_MS : CUT_MS;
  const played = legs.flatMap((leg, k) => {
    const [fold, turn] = turnApart(leg);
    const length = leg.cut ? Math.max(own[k]!, least) : own[k]!;
    return turn
      ? [
          { leg: fold, length },
          { leg: turn, length: LENGTHS.turn },
        ]
      : { leg, length };
  });
  const lengths = played.map(({ length }) => length);
  return {
    legs: played.map(({ leg }) => leg),
    folds: op.kind === 'repeat' ? quickened(lengths) : lengths,
  };
}

/** A fold and then the turn of the model it also makes, if it does: the two at once are hard to follow. */
function turnApart(leg: FoldMotionLeg): [FoldMotionLeg, FoldMotionLeg?] {
  if (!leg.paper) return [leg];
  // The view it starts in, of the frame of the state it lands.
  const { r } = foldFrameMotionOf(leg.landing);
  const kept = multiplyMat3(foldHomeRotation(leg.start_view), transposeMat3(r));
  if (isSameFoldRotation(kept, foldHomeRotation(leg.goal_view))) return [leg];
  const start_view = viewOf(kept);
  return [
    { ...leg, goal_view: start_view },
    { ...leg, start_view, paper: null, cut: null, landing: null },
  ];
}

/** The view whose home camera is `rotation`. */
const viewOf = ([a, b, c, d, e, f, g, h, i]: Mat3): FoldView => ({
  flipped: false,
  rotation: 0,
  tilt: [
    [a, b, c],
    [d, e, f],
    [g, h, i],
  ],
});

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

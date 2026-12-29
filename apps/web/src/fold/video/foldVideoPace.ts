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
import { FOLD_VIDEO_BETWEEN_MS, FOLD_VIDEO_UNMOVED_MS } from './foldVideoPlan';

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

/** The longest a Repeat's folds play, with the gaps between them, and those of several steps played as one. */
const REPEAT_MS = 4000;
const RUN_MS = 8000;
/** The least of its own length a fold is quickened to: less is a flicker, so a Repeat of more than a dozen folds plays longer. */
const QUICKEST = 0.15;

/** How long a plain fold plays, and a step that only turns the model. */
export const FOLD_VIDEO_FOLD_MS = LENGTHS.valley;
export const FOLD_VIDEO_TURN_MS = LENGTHS.turn;

const HOME: FoldView = { flipped: false, rotation: 0 };
/** The motion of a step that stands still, and of one whose pose alone says how it turns the model. */
export const FOLD_VIDEO_NO_MOTION: FoldMotionLeg = {
  start_view: HOME,
  goal_view: HOME,
  landing: null,
  cut: null,
  paper: null,
};

/** What a step plays: its motions, and how long each takes. */
export type FoldVideoFolds = Pick<FoldVideoStepRead, 'legs'> & Pick<FoldVideoStep, 'folds'>;

/** One length for each leg of the motion the engine gives `op` (`FoldEngineMotionCalls.motion`), in its order, as if all of them moved. */
export function foldVideoPace(op: FoldOp): readonly number[] {
  const lengths = ownLengths(op);
  return op.kind === 'repeat' ? quickened(lengths, REPEAT_MS) : lengths;
}

/** Several steps of a sequence as one of a video: no longer than a viewer keeps the first of them in mind. */
export function foldVideoRun(steps: readonly FoldVideoFolds[]): FoldVideoFolds {
  return {
    legs: steps.flatMap(({ legs }) => legs),
    folds: quickened(
      steps.flatMap(({ folds }) => folds),
      RUN_MS
    ),
  };
}

/**
 * The motion the engine gives `op` as the video plays it, once it is known
 * which of its legs jump to their result and which turn the model too. Null
 * for a change nobody has a fold for, which is as much to follow as an
 * imported pattern.
 */
export function foldVideoFolds(op: FoldOp | null, legs: readonly FoldMotionLeg[]): FoldVideoFolds {
  const kind = op?.kind ?? 'cp-jump';
  const own = op ? ownLengths(op) : [LENGTHS['cp-jump']];
  if (own.length !== legs.length)
    throw new RangeError(`A ${kind} has ${legs.length} motions, and time for ${own.length}`);
  const least = kind === 'precrease' ? PRECREASE_CUT_MS : CUT_MS;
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
    folds: kind === 'repeat' ? quickened(lengths, REPEAT_MS) : lengths,
  };
}

/**
 * What `leg` changes of paper that lies still: the creases it comes to have,
 * without the folds that made them, or layers that are hidden.
 */
export const foldVideoUnmoved = (leg: FoldMotionLeg): FoldVideoFolds => ({
  legs: [leg],
  folds: [FOLD_VIDEO_UNMOVED_MS],
});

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

/** Lengths that with the gaps between them come to no more than `most`. */
function quickened(lengths: readonly number[], most: number): readonly number[] {
  const room = most - FOLD_VIDEO_BETWEEN_MS * (lengths.length - 1);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const share = Math.min(1, Math.max(QUICKEST, room / total));
  return lengths.map((length) => length * share);
}

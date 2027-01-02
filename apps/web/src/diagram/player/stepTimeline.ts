/**
 * What can be done with a step of a recorded diagram, and what happens when as
 * it is folded: its marks go and its layers close, its folds are made one after
 * another, and its layers open again. How far it is, is one share of all of
 * that, 0 before the step and 1 after it: what a slider holds.
 *
 * Pure.
 */
import type { FoldVideoStepAt } from '../../fold/video/foldVideoPlan';
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import type { RecordedStep } from './recordedDiagram';

/**
 * `moves`: its paper can be taken through it. `jumps`: only before and after
 * are known. `still`: nothing changes in it. `picture`: nor is there paper to
 * turn, only a drawing of it.
 */
export type StepMotion = 'moves' | 'jumps' | 'still' | 'picture';

export interface StepTimeline {
  motion: StepMotion;
  /** The share in which the marks go and the layers close, before the paper moves. */
  lead: number;
  /** The share in which the layers open again, once it lies still. */
  tail: number;
  legs: readonly StepTimelineLeg[];
}

interface StepTimelineLeg {
  from: number;
  to: number;
  ms: number;
}

/** Where a step is, and how far its layers are open there: 1 is as far as they are to be. */
export interface StepMoment extends FoldVideoStepAt {
  open: number;
}

const LEAD_MS = 360;
const TAIL_MS = 280;
/** How long a fold that is not shown takes among others that are. */
const JUMP_MS = 560;
const FOLD_MS = 800;

const clamp = (share: number) => Math.min(1, Math.max(0, share));

export function stepTimeline(step: RecordedStep): StepTimeline {
  const { read, isTurn, drawing, spread } = step;
  const { opening, legs } = read;
  const unmoved = { lead: 0, tail: 0, legs: [] };
  if (opening === null) return { ...unmoved, motion: 'picture' };
  if (!isTurn && !legs.some((leg) => leg.paper && !leg.cut)) {
    return { ...unmoved, motion: legs.some((leg) => leg.cut) ? 'jumps' : 'still' };
  }
  const isDrawn = Boolean(drawing?.paper || drawing?.marks.length);
  const lead = isDrawn || (spread.before && !isTurn) ? LEAD_MS : 0;
  const tail = spread.after && !isTurn ? TAIL_MS : 0;
  const times = legs.map((leg, k) => (leg.cut ? JUMP_MS : (step.folds[k] ?? FOLD_MS)));
  let passed = lead;
  const spans = times.map((ms) => ({ from: passed, to: (passed += ms), ms }));
  // Not added up again: in another order, the last fold could end a hair before the step does.
  const whole = passed + tail;
  return {
    motion: 'moves',
    lead: lead / whole,
    tail: tail / whole,
    legs: spans.map(({ from, to, ms }) => ({ from: from / whole, to: to / whole, ms })),
  };
}

/** All that happens as a step is folded, one after another. */
export const stepParts = ({
  lead,
  tail,
  legs,
}: StepTimeline): readonly (StepTimelineLeg & { isFold: boolean })[] =>
  [
    { from: 0, to: lead, ms: LEAD_MS, isFold: false },
    ...legs.map((leg) => ({ ...leg, isFold: true })),
    { from: 1 - tail, to: 1, ms: TAIL_MS, isFold: false },
  ].filter(({ from, to }) => to > from);

/** Step `k` of a diagram, `folded` of the way through it. */
export function stepMomentAt(
  k: number,
  { isTurn, read }: RecordedStep,
  { motion, lead, tail, legs }: StepTimeline,
  folded: number
): StepMoment {
  const before = { step: k, marks: 1, fold: 0, progress: 0, open: 1 };
  const after = { step: k, marks: 0, fold: read.legs.length - 1, progress: 1, open: 1 };
  if (motion === 'jumps') return folded < 0.5 ? before : after;
  if (motion !== 'moves') return before;
  if (isTurn) return { ...before, marks: 0, progress: folded };
  if (folded < lead) {
    const gone = folded / lead;
    // The marks are all but gone before the layers under them close.
    const marks = 1 - easeInOutSine(clamp(gone / 0.6));
    return { ...before, marks, open: 1 - easeInOutSine(clamp((gone - 0.35) / 0.65)) };
  }
  if (folded > 1 - tail) return { ...after, open: easeInOutSine((folded - 1 + tail) / tail) };
  const found = legs.findIndex(({ to }) => folded <= to + 1e-6);
  const fold = found < 0 ? legs.length - 1 : found;
  const { from, to } = legs[fold]!;
  return { step: k, marks: 0, fold, progress: clamp((folded - from) / (to - from)), open: 0 };
}

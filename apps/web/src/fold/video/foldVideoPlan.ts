/**
 * When each step of a video plays (`foldVideo.ts`): its words come up, the
 * marks the Diagram draws on its paper stand and go if the video shows them,
 * its folds are made one after another, and it rests before the next. A step
 * without folds only stands, its marks with it. As a step rests and the words
 * of the next come up, the camera moves to where that is seen from, or the one
 * fades into the other. Times are milliseconds at normal speed.
 */
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import {
  FOLD_VIDEO_FPS,
  type FoldVideoPace,
  type FoldVideoRange,
  type FoldVideoStep,
} from './foldVideo';

/** From a step's words coming up to its marks being there or its first fold. */
export const FOLD_VIDEO_LEAD_MS = 336;
/** Between two folds of one step. */
export const FOLD_VIDEO_BETWEEN_MS = 136;
/** From a step's last fold landing to the next step. */
export const FOLD_VIDEO_REST_MS = 256;
/** How long the last picture stays. */
export const FOLD_VIDEO_END_MS = 1600;
/** How long a step's marks take to come up, as its lead ends, and to go once they have stood. */
export const FOLD_VIDEO_FADE_MS = 240;
/** How long a step whose paper does not move stands, or longer where its marks do. */
export const FOLD_VIDEO_STILL_MS = 2200;
/** What only comes up on paper that lies still plays: a frame, as there is no motion to follow. */
export const FOLD_VIDEO_UNMOVED_MS = 1000 / FOLD_VIDEO_FPS;
/** From one step to the next: the camera on its way, or the one fading into the other. */
export const FOLD_VIDEO_PASS_MS = FOLD_VIDEO_REST_MS + FOLD_VIDEO_LEAD_MS;

interface Span {
  start: number;
  end: number;
}

export interface FoldVideoPlanStep extends Span {
  /** While it stands before its paper moves; empty for a step that does not. */
  stands: Span;
  /** Whether its marks show then. */
  marked: boolean;
  /** None for a step that only stands. */
  folds: readonly Span[];
  /** The step before it fades into it. */
  apart: boolean;
}

export interface FoldVideoPlan {
  pace: FoldVideoPace;
  steps: readonly FoldVideoPlanStep[];
}

/** A step at one time. */
export interface FoldVideoStepAt {
  step: number;
  /** How much its marks show, 0 to 1. */
  marks: number;
  /** The fold of it that is under way, and how far: 0 before it moves, 1 once it has landed. */
  fold: number;
  progress: number;
}

/** What a video shows at one time: the step whose words show. */
export interface FoldVideoMoment extends FoldVideoStepAt {
  /**
   * Where the camera is: `settled` (0 to 1) of the way from where one step is
   * seen to where another is, or to where the last picture is (null).
   */
  camera: { from: number; to: number | null; settled: number };
  /** The step it fades into, or out of, and how much that one shows, 0 to 1: the camera is on each for itself. */
  fading?: FoldVideoStepAt & { share: number };
}

export function planFoldVideo(steps: readonly FoldVideoStep[], pace: FoldVideoPace): FoldVideoPlan {
  // Marks stand as long as was asked for, however fast the paper moves.
  const standing = pace.diagram * pace.rate;
  let clock = 0;
  const pass = (length: number): Span => {
    const start = clock;
    clock += length;
    return { start, end: clock };
  };
  return {
    pace,
    steps: steps.map((step): FoldVideoPlanStep => {
      const { start } = pass(FOLD_VIDEO_LEAD_MS);
      const marked = standing > 0 && step.marked === true;
      const moves = step.folds.some((length) => length > FOLD_VIDEO_UNMOVED_MS);
      const least = moves ? 0 : FOLD_VIDEO_STILL_MS;
      const stands = pass(Math.max(least, marked ? standing : 0));
      if (marked && step.folds.length > 0) pass(FOLD_VIDEO_FADE_MS);
      const folds = step.folds.map((length, index) => {
        if (index > 0) pass(FOLD_VIDEO_BETWEEN_MS);
        return pass(length);
      });
      const { end } = pass(FOLD_VIDEO_REST_MS);
      return { start, end, stands, marked, folds, apart: step.apart === true };
    }),
  };
}

/** How much of a plan's time one frame of the file is. */
export const foldVideoFrameMs = ({ pace }: FoldVideoPlan): number =>
  (1000 / FOLD_VIDEO_FPS) * pace.rate;

/** How long a range of steps plays. */
export function foldVideoLength(plan: FoldVideoPlan, range: FoldVideoRange): number {
  const first = plan.steps[range.first];
  const last = plan.steps[range.last];
  return first && last ? last.end - first.start + FOLD_VIDEO_END_MS : 0;
}

/** How many frames of the file it plays. */
export function foldVideoFrames(plan: FoldVideoPlan, range: FoldVideoRange): number {
  return Math.round(foldVideoLength(plan, range) / foldVideoFrameMs(plan));
}

/** Where a step starts in a range, in the range's own time. */
export function foldVideoStepStart(
  plan: FoldVideoPlan,
  range: FoldVideoRange,
  step: number
): number {
  return (plan.steps[step]?.start ?? 0) - (plan.steps[range.first]?.start ?? 0);
}

/** What a range shows `at` milliseconds from its start: its last picture from there on. */
export function foldVideoMomentAt(
  plan: FoldVideoPlan,
  range: FoldVideoRange,
  at: number
): FoldVideoMoment {
  const time = (plan.steps[range.first]?.start ?? 0) + Math.max(0, at);
  let step = range.first;
  while (step < range.last && plan.steps[step + 1]!.start <= time) step += 1;
  return { ...stepAt(plan, range, step, time), ...passingAt(plan, range, step, time) };
}

const NO_STEP: FoldVideoPlanStep = {
  start: 0,
  end: 0,
  stands: { start: 0, end: 0 },
  marked: false,
  folds: [],
  apart: false,
};

function stepAt(
  plan: FoldVideoPlan,
  range: FoldVideoRange,
  step: number,
  time: number
): FoldVideoStepAt {
  const { folds } = plan.steps[step] ?? NO_STEP;
  let fold = 0;
  while (fold + 1 < folds.length && folds[fold + 1]!.start <= time) fold += 1;
  const span = folds[fold];
  return {
    step,
    marks: shareOfMarks(plan, range, step, time),
    fold,
    progress: span ? easeInOutSine((time - span.start) / (span.end - span.start)) : 1,
  };
}

/** How it comes from the step before, or goes on to the next. */
function passingAt(
  plan: FoldVideoPlan,
  range: FoldVideoRange,
  step: number,
  time: number
): Pick<FoldVideoMoment, 'camera' | 'fading'> {
  const { stands, end, apart } = plan.steps[step] ?? NO_STEP;
  const [rested, lead] = [time - (end - FOLD_VIDEO_REST_MS), stands.start - time];
  const still = { camera: { from: step, to: step, settled: 1 } };
  const fading = (other: number, share: number) => ({
    ...still,
    fading: { ...stepAt(plan, range, other, time), share },
  });
  if (rested >= 0) {
    const settled = easeInOutSine(rested / FOLD_VIDEO_PASS_MS);
    if (step === range.last) return { camera: { from: step, to: null, settled } };
    if (plan.steps[step + 1]!.apart) return fading(step + 1, settled);
    return { camera: { from: step, to: step + 1, settled } };
  }
  if (lead > 0 && step > range.first) {
    const settled = easeInOutSine(1 - lead / FOLD_VIDEO_PASS_MS);
    if (apart) return fading(step - 1, 1 - settled);
    return { camera: { from: step - 1, to: step, settled } };
  }
  return still;
}

/**
 * How much of a step's marks shows. Those of a step that a video opens on, or
 * that another fades into, are there from the first; those of one without folds
 * stay to its end, and go by then only where the next starts on the same paper.
 */
function shareOfMarks(
  { steps }: FoldVideoPlan,
  { first, last }: FoldVideoRange,
  step: number,
  time: number
): number {
  const { stands, end, marked, folds, apart } = steps[step] ?? NO_STEP;
  if (!marked) return 0;
  const goesOn = step < last && !steps[step + 1]!.apart;
  const come = step === first || apart ? Infinity : time - (stands.start - FOLD_VIDEO_FADE_MS);
  const gone = folds.length > 0 ? stands.end + FOLD_VIDEO_FADE_MS : goesOn ? end : Infinity;
  return easeInOutSine(Math.min(come, gone - time) / FOLD_VIDEO_FADE_MS);
}

/**
 * Where in a plan the same steps show what another shows `at` milliseconds
 * from their start: each part of a step at the same share of itself.
 */
export function foldVideoSamePlace(
  was: FoldVideoPlan,
  now: FoldVideoPlan,
  range: FoldVideoRange,
  at: number
): number {
  const [before, after] = [turnsOf(was, range), turnsOf(now, range)];
  const next = before.findIndex((turn) => turn > at);
  if (next < 0) return after.at(-1) ?? 0;
  if (next === 0) return 0;
  const share = (at - before[next - 1]!) / (before[next]! - before[next - 1]!);
  return after[next - 1]! + share * (after[next]! - after[next - 1]!);
}

/** The times at which one part of a range ends and the next begins: as many for the same steps in any plan. */
function turnsOf(plan: FoldVideoPlan, range: FoldVideoRange): number[] {
  const steps = plan.steps.slice(range.first, range.last + 1);
  const turns = steps.flatMap(({ start, stands, folds, end }) => [
    start,
    stands.start,
    stands.end,
    ...folds.flatMap((fold) => [fold.start, fold.end]),
    end,
  ]);
  const opens = steps[0]?.start ?? 0;
  return [...turns.map((time) => time - opens), foldVideoLength(plan, range)];
}

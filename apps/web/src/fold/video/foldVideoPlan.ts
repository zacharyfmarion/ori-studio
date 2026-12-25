/**
 * When each step of a video plays (`foldVideo.ts`): its words come up, the
 * marks the Diagram draws on its paper stand and go if the video shows them,
 * its folds are made one after another, and it rests before the next. The
 * camera moves to where a step is seen from as the step before rests and its
 * own words come up. Times are milliseconds at normal speed.
 */
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import {
  FOLD_VIDEO_FPS,
  type FoldVideoPace,
  type FoldVideoRange,
  type FoldVideoStep,
} from './foldVideo';

/** From a step's words coming up to its marks being there or its first fold. */
export const FOLD_VIDEO_LEAD_MS = 420;
/** Between two folds of one step. */
export const FOLD_VIDEO_BETWEEN_MS = 170;
/** From a step's last fold landing to the next step. */
export const FOLD_VIDEO_REST_MS = 320;
/** How long the last picture stays. */
export const FOLD_VIDEO_END_MS = 1600;
/** How long a step's marks take to come up, as its lead ends, and to go once they have stood. */
export const FOLD_VIDEO_FADE_MS = 300;
/** The camera's time to move from one step to the next. */
const PAN_MS = FOLD_VIDEO_REST_MS + FOLD_VIDEO_LEAD_MS;

interface Span {
  start: number;
  end: number;
}

export interface FoldVideoPlanStep extends Span {
  /** While its marks stand; empty for a step that shows none. */
  diagram: Span;
  folds: readonly Span[];
}

export interface FoldVideoPlan {
  pace: FoldVideoPace;
  steps: readonly FoldVideoPlanStep[];
}

/** What a video shows at one time. */
export interface FoldVideoMoment {
  /** The step whose words show. */
  step: number;
  /** How much its marks show, 0 to 1. */
  marks: number;
  /** The fold of it that is under way, and how far: 0 before it moves, 1 once it has landed. */
  fold: number;
  progress: number;
  /**
   * Where the camera is: `settled` (0 to 1) of the way from where one step is
   * seen to where another is, or to where the last picture is (null).
   */
  camera: { from: number; to: number | null; settled: number };
}

export function planFoldVideo(steps: readonly FoldVideoStep[], pace: FoldVideoPace): FoldVideoPlan {
  // They stand as long as was asked for, however fast the paper moves.
  const standing = pace.diagram * pace.rate;
  let clock = 0;
  const pass = (length: number): Span => {
    const start = clock;
    clock += length;
    return { start, end: clock };
  };
  return {
    pace,
    steps: steps.map((step) => {
      const { start } = pass(FOLD_VIDEO_LEAD_MS);
      const shows = standing > 0 && step.marked === true;
      const diagram = pass(shows ? standing : 0);
      if (shows) pass(FOLD_VIDEO_FADE_MS);
      const folds = step.folds.map((length, index) => {
        if (index > 0) pass(FOLD_VIDEO_BETWEEN_MS);
        return pass(length);
      });
      const { end } = pass(FOLD_VIDEO_REST_MS);
      return { start, end, diagram, folds };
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
  const { diagram, folds, end } = plan.steps[step] ?? NO_STEP;
  let fold = 0;
  while (fold + 1 < folds.length && folds[fold + 1]!.start <= time) fold += 1;
  const span = folds[fold];
  return {
    step,
    marks: diagram.end > diagram.start ? shareOfMarks(diagram, time, step === range.first) : 0,
    fold,
    progress: span ? easeInOutSine((time - span.start) / (span.end - span.start)) : 1,
    camera: cameraAt(step, range, {
      resting: time - (end - FOLD_VIDEO_REST_MS),
      lead: diagram.start - time,
    }),
  };
}

const NO_STEP: FoldVideoPlanStep = {
  start: 0,
  end: 0,
  diagram: { start: 0, end: 0 },
  folds: [],
};

/** Where the camera is once a step has been `resting` for a time, or with some of its `lead` still to come. */
function cameraAt(
  step: number,
  { first, last }: FoldVideoRange,
  { resting, lead }: { resting: number; lead: number }
): FoldVideoMoment['camera'] {
  if (resting >= 0) {
    const to = step < last ? step + 1 : null;
    return { from: step, to, settled: easeInOutSine(resting / PAN_MS) };
  }
  if (lead > 0 && step > first)
    return { from: step - 1, to: step, settled: easeInOutSine(1 - lead / PAN_MS) };
  return { from: step, to: step, settled: 1 };
}

/** How much of a step's marks shows. Those of the step a video opens on are there from its first picture. */
function shareOfMarks({ start, end }: Span, time: number, opens: boolean): number {
  const come = opens ? Infinity : time - (start - FOLD_VIDEO_FADE_MS);
  const go = end + FOLD_VIDEO_FADE_MS - time;
  return easeInOutSine(Math.min(come, go) / FOLD_VIDEO_FADE_MS);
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
  const turns = steps.flatMap(({ start, diagram, folds, end }) => [
    start,
    diagram.start,
    diagram.end,
    ...folds.flatMap((fold) => [fold.start, fold.end]),
    end,
  ]);
  const opens = steps[0]?.start ?? 0;
  return [...turns.map((time) => time - opens), foldVideoLength(plan, range)];
}

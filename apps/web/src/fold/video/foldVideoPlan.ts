/**
 * When each step of a video plays (`foldVideo.ts`): its words come up and the
 * camera moves to where it is seen from, its folds are made one after another,
 * and it rests before the next. Times are milliseconds at normal speed.
 *
 * Read from the script alone, never from how the paper turns out to move, so
 * the length is known at once and a step whose paper jumps lasts as long as one
 * that moves.
 */
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import type { FoldVideoRange, FoldVideoStep } from './foldVideo';

/** From a step's words coming up to its paper moving: the camera's time to move. */
export const FOLD_VIDEO_LEAD_MS = 420;
/** Between two folds of one step. */
export const FOLD_VIDEO_BETWEEN_MS = 170;
/** From a step's last fold landing to the next step. */
export const FOLD_VIDEO_REST_MS = 320;
/** How long the last picture stays. */
export const FOLD_VIDEO_END_MS = 1600;

interface Span {
  start: number;
  end: number;
}

export interface FoldVideoPlanStep extends Span {
  folds: readonly Span[];
}

export interface FoldVideoPlan {
  steps: readonly FoldVideoPlanStep[];
}

/** What a video shows at one time. */
export interface FoldVideoMoment {
  /** The step whose words show. */
  step: number;
  /** The fold of it that is under way, and how far: 0 before it moves, 1 once it has landed. */
  fold: number;
  progress: number;
  /** How far the camera is from where the step before was seen (0) to where this one is (1). */
  settled: number;
}

export function planFoldVideo(steps: readonly FoldVideoStep[]): FoldVideoPlan {
  let clock = 0;
  return {
    steps: steps.map((step) => {
      const start = clock;
      clock += FOLD_VIDEO_LEAD_MS;
      const folds = step.folds.map((length, index) => {
        if (index > 0) clock += FOLD_VIDEO_BETWEEN_MS;
        const span = { start: clock, end: clock + length };
        clock = span.end;
        return span;
      });
      clock += FOLD_VIDEO_REST_MS;
      return { start, end: clock, folds };
    }),
  };
}

/** How long a range of steps plays. */
export function foldVideoLength(plan: FoldVideoPlan, range: FoldVideoRange): number {
  const first = plan.steps[range.first];
  const last = plan.steps[range.last];
  return first && last ? last.end - first.start + FOLD_VIDEO_END_MS : 0;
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
  const { start, folds } = plan.steps[step] ?? { start: 0, folds: [] };
  let fold = 0;
  while (fold + 1 < folds.length && folds[fold + 1]!.start <= time) fold += 1;
  const span = folds[fold];
  return {
    step,
    fold,
    progress: span ? easeInOutSine((time - span.start) / (span.end - span.start)) : 1,
    // The first step of a video opens where it is seen from.
    settled: step === range.first ? 1 : easeInOutSine((time - start) / FOLD_VIDEO_LEAD_MS),
  };
}

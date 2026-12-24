import { describe, expect, it } from 'vitest';
import {
  FOLD_VIDEO_BETWEEN_MS,
  FOLD_VIDEO_END_MS,
  FOLD_VIDEO_LEAD_MS,
  FOLD_VIDEO_REST_MS,
  foldVideoLength,
  foldVideoMomentAt,
  foldVideoStepStart,
  planFoldVideo,
} from './foldVideoPlan';

/** A fold, a fold and unfold, a turn. */
const plan = planFoldVideo([
  { number: 1, folds: [1000] },
  { number: 2, folds: [800, 600] },
  { number: null, folds: [1400] },
]);
const all = { first: 0, last: 2 };
const second = foldVideoStepStart(plan, all, 1);
const third = foldVideoStepStart(plan, all, 2);

describe('the plan of a video', () => {
  it('starts each step when the one before it has rested', () => {
    expect(foldVideoStepStart(plan, all, 0)).toBe(0);
    expect(second).toBe(FOLD_VIDEO_LEAD_MS + 1000 + FOLD_VIDEO_REST_MS);
    expect(third).toBe(
      second + FOLD_VIDEO_LEAD_MS + 800 + FOLD_VIDEO_BETWEEN_MS + 600 + FOLD_VIDEO_REST_MS
    );
    expect(foldVideoLength(plan, all)).toBe(
      third + FOLD_VIDEO_LEAD_MS + 1400 + FOLD_VIDEO_REST_MS + FOLD_VIDEO_END_MS
    );
  });

  it('opens on the paper before the first step, already in place', () => {
    expect(foldVideoMomentAt(plan, all, 0)).toEqual({ step: 0, fold: 0, progress: 0, settled: 1 });
  });

  it('moves the camera and not the paper while a step’s words come up', () => {
    const middle = foldVideoMomentAt(plan, all, second + FOLD_VIDEO_LEAD_MS / 2);
    expect(middle).toMatchObject({ step: 1, fold: 0, progress: 0 });
    expect(middle.settled).toBeCloseTo(0.5, 12);
    expect(foldVideoMomentAt(plan, all, second)).toMatchObject({ step: 1, settled: 0 });
    expect(foldVideoMomentAt(plan, all, second + FOLD_VIDEO_LEAD_MS)).toMatchObject({
      step: 1,
      fold: 0,
      progress: 0,
      settled: 1,
    });
  });

  it('makes a fold, and holds it until the next one starts', () => {
    const folding = second + FOLD_VIDEO_LEAD_MS;
    const midway = foldVideoMomentAt(plan, all, folding + 400);
    expect(midway).toMatchObject({ step: 1, fold: 0 });
    expect(midway.progress).toBeCloseTo(0.5, 12);
    expect(foldVideoMomentAt(plan, all, folding + 800 + FOLD_VIDEO_BETWEEN_MS / 2)).toMatchObject({
      step: 1,
      fold: 0,
      progress: 1,
    });
    expect(foldVideoMomentAt(plan, all, folding + 800 + FOLD_VIDEO_BETWEEN_MS)).toMatchObject({
      step: 1,
      fold: 1,
      progress: 0,
    });
  });

  it('rests on the landed step until the next one starts', () => {
    const resting = foldVideoMomentAt(plan, all, third - 1);
    expect(resting).toEqual({ step: 1, fold: 1, progress: 1, settled: 1 });
    expect(foldVideoMomentAt(plan, all, third)).toMatchObject({ step: 2, fold: 0, progress: 0 });
  });

  it('stays on its last picture from its last step on', () => {
    const last = { step: 2, fold: 0, progress: 1, settled: 1 };
    const length = foldVideoLength(plan, all);
    expect(foldVideoMomentAt(plan, all, length - FOLD_VIDEO_END_MS)).toEqual(last);
    expect(foldVideoMomentAt(plan, all, length)).toEqual(last);
    expect(foldVideoMomentAt(plan, all, length + 60_000)).toEqual(last);
  });

  it('plays some of the steps in their own time, opening where the first is seen from', () => {
    const later = { first: 1, last: 1 };
    expect(foldVideoStepStart(plan, later, 1)).toBe(0);
    expect(foldVideoMomentAt(plan, later, 0)).toEqual({
      step: 1,
      fold: 0,
      progress: 0,
      settled: 1,
    });
    expect(foldVideoLength(plan, later)).toBe(third - second + FOLD_VIDEO_END_MS);
    expect(foldVideoMomentAt(plan, later, foldVideoLength(plan, later))).toMatchObject({
      step: 1,
      fold: 1,
      progress: 1,
    });
  });

  it('shows nothing before its start that it does not show at it', () => {
    expect(foldVideoMomentAt(plan, all, -500)).toEqual(foldVideoMomentAt(plan, all, 0));
  });
});

import { describe, expect, it } from 'vitest';
import type { FoldVideoPace, FoldVideoStep } from './foldVideo';
import {
  FOLD_VIDEO_BETWEEN_MS,
  FOLD_VIDEO_END_MS,
  FOLD_VIDEO_FADE_MS,
  FOLD_VIDEO_LEAD_MS,
  FOLD_VIDEO_REST_MS,
  foldVideoFrameMs,
  foldVideoFrames,
  foldVideoLength,
  foldVideoMomentAt,
  foldVideoSamePlace,
  foldVideoStepStart,
  planFoldVideo,
} from './foldVideoPlan';

const NORMAL: FoldVideoPace = { rate: 1, diagram: 0 };
/** A fold, a fold and unfold, a turn. */
const STEPS: readonly FoldVideoStep[] = [
  { number: 1, folds: [1000], marked: true },
  { number: 2, folds: [800, 600], marked: true },
  { number: null, folds: [1400] },
];
const plan = planFoldVideo(STEPS, NORMAL);
const all = { first: 0, last: 2 };
const second = foldVideoStepStart(plan, all, 1);
const third = foldVideoStepStart(plan, all, 2);
/** The camera on one step, and done getting there. */
const still = (step: number) => ({ from: step, to: step, settled: 1 });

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

  it('opens on the paper before the first step, the camera in place', () => {
    expect(foldVideoMomentAt(plan, all, 0)).toEqual({
      step: 0,
      marks: 0,
      fold: 0,
      progress: 0,
      camera: still(0),
    });
  });

  it('makes a fold, and holds it until the next one starts', () => {
    const folding = second + FOLD_VIDEO_LEAD_MS;
    const midway = foldVideoMomentAt(plan, all, folding + 400);
    expect(midway).toMatchObject({ step: 1, fold: 0, camera: still(1) });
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

  it('moves the camera from one step to the next while neither’s paper moves', () => {
    const resting = second - FOLD_VIDEO_REST_MS;
    const folding = second + FOLD_VIDEO_LEAD_MS;
    const at = (time: number) => foldVideoMomentAt(plan, all, time);
    expect(at(resting - 1).camera).toEqual(still(0));
    expect(at(resting)).toMatchObject({ step: 0, progress: 1, camera: { from: 0, to: 1 } });
    expect(at(resting).camera.settled).toBe(0);
    // Halfway through its way, whichever of the two steps the words are of by then.
    const middle = (resting + folding) / 2;
    expect(at(middle)).toMatchObject({ step: 1, progress: 0, camera: { from: 0, to: 1 } });
    expect(at(middle).camera.settled).toBeCloseTo(0.5, 12);
    expect(at(second - 1e-6).camera.settled).toBeCloseTo(at(second).camera.settled, 6);
    expect(at(folding)).toMatchObject({ step: 1, progress: 0, camera: still(1) });
  });

  it('ends on its last picture, the camera on what the last step comes to', () => {
    const last = { step: 2, marks: 0, fold: 0, progress: 1 };
    const length = foldVideoLength(plan, all);
    expect(foldVideoMomentAt(plan, all, length - FOLD_VIDEO_END_MS - 1).camera.to).toBeNull();
    for (const at of [length - FOLD_VIDEO_END_MS / 2, length, length + 60_000])
      expect(foldVideoMomentAt(plan, all, at)).toEqual({
        ...last,
        camera: { from: 2, to: null, settled: 1 },
      });
  });

  it('plays some of the steps in their own time, opening where the first is seen from', () => {
    const later = { first: 1, last: 1 };
    expect(foldVideoStepStart(plan, later, 1)).toBe(0);
    expect(foldVideoMomentAt(plan, later, 0)).toMatchObject({
      step: 1,
      fold: 0,
      progress: 0,
      camera: still(1),
    });
    expect(foldVideoLength(plan, later)).toBe(third - second + FOLD_VIDEO_END_MS);
    expect(foldVideoMomentAt(plan, later, foldVideoLength(plan, later))).toMatchObject({
      step: 1,
      fold: 1,
      progress: 1,
      camera: { from: 1, to: null },
    });
  });

  it('shows nothing before its start that it does not show at it', () => {
    expect(foldVideoMomentAt(plan, all, -500)).toEqual(foldVideoMomentAt(plan, all, 0));
  });

  it('has as many frames as its length takes at its rate', () => {
    const fast = planFoldVideo(STEPS, { rate: 2, diagram: 0 });
    expect(foldVideoFrames(plan, all)).toBe(Math.round((foldVideoLength(plan, all) * 30) / 1000));
    expect(foldVideoFrameMs(fast)).toBeCloseTo(2 * foldVideoFrameMs(plan), 12);
    expect(foldVideoFrames(fast, all)).toBe(Math.round((foldVideoLength(plan, all) * 15) / 1000));
  });
});

describe('the diagram before a step', () => {
  const shown = planFoldVideo(STEPS, { rate: 1, diagram: 1500 });

  it('stands before the paper of a step that has marks moves, and fades', () => {
    const start = foldVideoStepStart(shown, all, 1);
    const at = (time: number) => foldVideoMomentAt(shown, all, start + time);
    const [standing, gone] = [
      FOLD_VIDEO_LEAD_MS + 1500,
      FOLD_VIDEO_LEAD_MS + 1500 + FOLD_VIDEO_FADE_MS,
    ];
    expect(at(0).marks).toBe(0);
    expect(at(FOLD_VIDEO_LEAD_MS - FOLD_VIDEO_FADE_MS / 2).marks).toBeCloseTo(0.5, 12);
    for (const time of [FOLD_VIDEO_LEAD_MS, standing]) expect(at(time).marks).toBe(1);
    expect(at(standing + FOLD_VIDEO_FADE_MS / 2).marks).toBeCloseTo(0.5, 12);
    expect(at(gone)).toMatchObject({ marks: 0, progress: 0, camera: still(1) });
    expect(at(gone + 400).progress).toBeCloseTo(0.5, 12);
  });

  it('is what a video opens on, whichever step that is', () => {
    for (const first of [0, 1])
      expect(foldVideoMomentAt(shown, { first, last: 2 }, 0)).toMatchObject({
        step: first,
        marks: 1,
        progress: 0,
        camera: still(first),
      });
  });

  it('leaves a step without marks as it was', () => {
    const start = foldVideoStepStart(shown, all, 2);
    expect(shown.steps[2]!.end - shown.steps[2]!.start).toBe(
      plan.steps[2]!.end - plan.steps[2]!.start
    );
    for (const time of [0, 420, 900])
      expect(foldVideoMomentAt(shown, all, start + time).marks).toBe(0);
  });

  it('stands as long however fast the paper moves', () => {
    for (const rate of [0.5, 1, 3]) {
      const { diagram } = planFoldVideo(STEPS, { rate, diagram: 1500 }).steps[0]!;
      expect((diagram.end - diagram.start) / rate).toBeCloseTo(1500, 9);
    }
  });
});

describe('the same place in another plan', () => {
  const shown = planFoldVideo(STEPS, { rate: 1, diagram: 1500 });

  it('is as far through the same fold', () => {
    for (const time of [500, 1300, second + 700, third + 900]) {
      const [was, now] = [
        foldVideoMomentAt(plan, all, time),
        foldVideoMomentAt(shown, all, foldVideoSamePlace(plan, shown, all, time)),
      ];
      expect(now).toMatchObject({ step: was.step, fold: was.fold });
      expect(now.progress).toBeCloseTo(was.progress, 9);
    }
  });

  it('is the start at the start and the end at the end, and the way back leads back', () => {
    expect(foldVideoSamePlace(plan, shown, all, 0)).toBe(0);
    const length = foldVideoLength(plan, all);
    expect(foldVideoSamePlace(plan, shown, all, length)).toBe(foldVideoLength(shown, all));
    for (const time of [100, 1300, second + 700, length - 10])
      expect(
        foldVideoSamePlace(shown, plan, all, foldVideoSamePlace(plan, shown, all, time))
      ).toBeCloseTo(time, 6);
  });
});

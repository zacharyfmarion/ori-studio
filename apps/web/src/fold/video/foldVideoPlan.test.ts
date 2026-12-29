import { describe, expect, it } from 'vitest';
import type { FoldVideoPace, FoldVideoStep } from './foldVideo';
import {
  FOLD_VIDEO_BETWEEN_MS,
  FOLD_VIDEO_END_MS,
  FOLD_VIDEO_FADE_MS,
  FOLD_VIDEO_LEAD_MS,
  FOLD_VIDEO_REST_MS,
  FOLD_VIDEO_STILL_MS,
  FOLD_VIDEO_UNMOVED_MS,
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
      const { stands } = planFoldVideo(STEPS, { rate, diagram: 1500 }).steps[0]!;
      expect((stands.end - stands.start) / rate).toBeCloseTo(1500, 9);
    }
  });
});

describe('a step without folds', () => {
  /** A fold, a step that only stands, and another fold on the same paper. */
  const steps: readonly FoldVideoStep[] = [
    { number: 1, folds: [1000], marked: true },
    { number: 2, folds: [], marked: true },
    { number: 3, folds: [1000], marked: true },
  ];
  const bare = planFoldVideo(steps, NORMAL);

  it('stands for a while, its paper at rest', () => {
    const start = foldVideoStepStart(bare, all, 1);
    expect(foldVideoStepStart(bare, all, 2) - start).toBe(
      FOLD_VIDEO_LEAD_MS + FOLD_VIDEO_STILL_MS + FOLD_VIDEO_REST_MS
    );
    for (const time of [FOLD_VIDEO_LEAD_MS, FOLD_VIDEO_LEAD_MS + FOLD_VIDEO_STILL_MS - 1])
      expect(foldVideoMomentAt(bare, all, start + time)).toEqual({
        step: 1,
        marks: 0,
        fold: 0,
        progress: 1,
        camera: still(1),
      });
  });

  it('stands as long before what only comes up on its paper, which is nothing to follow', () => {
    const standsWith = (folds: number[]) => {
      const { stands } = planFoldVideo([{ number: 1, folds }], NORMAL).steps[0]!;
      return stands.end - stands.start;
    };
    expect(standsWith([FOLD_VIDEO_UNMOVED_MS])).toBe(FOLD_VIDEO_STILL_MS);
    expect(standsWith([1000, FOLD_VIDEO_UNMOVED_MS])).toBe(0);
  });

  it('stands longer for marks that do, and no shorter for others', () => {
    const lengthWith = (diagram: number) => {
      const { stands } = planFoldVideo(steps, { rate: 1, diagram }).steps[1]!;
      return stands.end - stands.start;
    };
    expect(lengthWith(5000)).toBe(5000);
    expect(lengthWith(500)).toBe(FOLD_VIDEO_STILL_MS);
  });

  it('keeps its marks until the next step’s paper, which is its own, is on its way', () => {
    const shown = planFoldVideo(steps, { rate: 1, diagram: 1500 });
    const next = foldVideoStepStart(shown, all, 2);
    const marksAt = (time: number) => foldVideoMomentAt(shown, all, time).marks;
    expect(marksAt(next - FOLD_VIDEO_FADE_MS)).toBe(1);
    expect(marksAt(next - FOLD_VIDEO_FADE_MS / 2)).toBeCloseTo(0.5, 12);
    expect(marksAt(next - 1e-6)).toBeCloseTo(0, 6);
    expect(marksAt(next)).toBe(0);
  });

  it('keeps them to the end where the video ends on it', () => {
    const shown = planFoldVideo(steps, { rate: 1, diagram: 1500 });
    const upTo = { first: 0, last: 1 };
    const length = foldVideoLength(shown, upTo);
    for (const time of [length - FOLD_VIDEO_END_MS - 100, length - FOLD_VIDEO_END_MS, length])
      expect(foldVideoMomentAt(shown, upTo, time)).toMatchObject({ step: 1, marks: 1 });
  });
});

describe('a step that does not go on from the one before', () => {
  const steps: readonly FoldVideoStep[] = [
    { number: 1, folds: [], marked: true },
    { number: 2, folds: [1000], marked: true, apart: true },
    { number: 3, folds: [1000], marked: true, apart: true },
  ];
  const shown = planFoldVideo(steps, { rate: 1, diagram: 1500 });
  const at = (time: number) => foldVideoMomentAt(shown, all, time);

  it('fades in over it, the camera still on each and the marks of both there', () => {
    const next = foldVideoStepStart(shown, all, 1);
    const [first, second] = [
      { step: 0, marks: 1, fold: 0, progress: 1 },
      { step: 1, marks: 1, fold: 0, progress: 0 },
    ];
    const [starts, ends] = [next - FOLD_VIDEO_REST_MS, next + FOLD_VIDEO_LEAD_MS];
    expect(at(starts - 1)).toEqual({ ...first, camera: still(0) });
    expect(at(starts)).toEqual({ ...first, camera: still(0), fading: { ...second, share: 0 } });
    const middle = at((starts + ends) / 2);
    expect(middle).toMatchObject({ ...second, camera: still(1), fading: first });
    expect(middle.fading!.share).toBeCloseTo(0.5, 12);
    // One picture on either side of the words changing.
    expect(at(next - 1e-6).fading!.share).toBeCloseTo(1 - at(next).fading!.share, 6);
    expect(at(ends)).toEqual({ ...second, camera: still(1) });
  });

  it('fades in once the folds of the one before are made and its marks are gone', () => {
    const next = foldVideoStepStart(shown, all, 2);
    expect(at(next - 1)).toMatchObject({ step: 1, marks: 0, progress: 1, fading: { step: 2 } });
    expect(at(next)).toMatchObject({ step: 2, fading: { step: 1, marks: 0, progress: 1 } });
  });

  it('does not where the video opens on it, or ends before it', () => {
    expect(foldVideoMomentAt(shown, { first: 1, last: 2 }, 0)).toEqual({
      step: 1,
      marks: 1,
      fold: 0,
      progress: 0,
      camera: still(1),
    });
    const alone = { first: 1, last: 1 };
    const end = foldVideoMomentAt(shown, alone, foldVideoLength(shown, alone));
    expect(end.fading).toBeUndefined();
    expect(end.camera).toEqual({ from: 1, to: null, settled: 1 });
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

  it('is as far through a step without folds, whether its marks have come or not', () => {
    const steps = [{ number: 1, folds: [] }, ...STEPS.slice(1)];
    const marked = [{ ...steps[0]!, marked: true }, ...steps.slice(1)];
    const [was, now] = [steps, marked].map((steps) =>
      planFoldVideo(steps, { rate: 1, diagram: 4400 })
    );
    const at = FOLD_VIDEO_LEAD_MS + FOLD_VIDEO_STILL_MS / 4;
    expect(foldVideoSamePlace(was!, now!, all, at)).toBeCloseTo(FOLD_VIDEO_LEAD_MS + 1100, 9);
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

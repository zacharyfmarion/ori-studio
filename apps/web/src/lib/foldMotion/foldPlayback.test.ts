import { describe, expect, it } from 'vitest';
import {
  FOLD_DURATION_MS,
  TURN_OVER_DURATION_MS,
  unfoldingLegs,
  FOLD_SWING_SHARE,
  TWIN_HOLD_MS,
  foldLegs,
  isFlat,
  isFolded,
  poseAt,
  runAtRest,
  runPose,
  snapFoldRun,
  tickFoldRun,
  toggleFoldRun,
  type FoldRun,
  FOLD_PACE,
  TURN_OVER_PACE,
  easeInOut,
  easeInOutSine,
  isComplete,
  runProgress,
  seekFoldRun,
} from './foldPlayback';

const single = () => runAtRest(foldLegs(1));
const twin = () => runAtRest(foldLegs(2));

/** Tick in frames of `ms` until the run stops or `limit` ms have passed. */
function playOut(run: FoldRun, ms = 50, limit = 20_000): FoldRun {
  let state = run;
  for (let t = 0; t < limit && state.playing; t += ms) state = tickFoldRun(state, ms);
  return state;
}

describe('a fold card', () => {
  it('folds to the end, rests folded, then unfolds on the next Play', () => {
    const going = toggleFoldRun(single());
    expect(going.playing).toBe(true);
    const folded = playOut(going);
    expect(isFolded(folded)).toBe(true);
    expect(runPose(folded)).toEqual({ flap: 0, angle: Math.PI, press: 1 });
    const back = toggleFoldRun(folded);
    expect(back.legs[0]?.heading).toBe('unfold');
    expect(back.at).toBe(1);
    const flat = playOut(back);
    expect(isFlat(flat)).toBe(true);
    expect(runPose(flat)).toBeNull();
    expect(flat.playing).toBe(false);
    // Flat again: Play folds, whatever the last run was.
    expect(toggleFoldRun(flat).legs[0]?.heading).toBe('fold');
  });

  it('pauses mid-flight and resumes the same way', () => {
    const halfway = tickFoldRun(toggleFoldRun(single()), FOLD_DURATION_MS / 2);
    expect(halfway.at).toBeCloseTo(0.5);
    const paused = toggleFoldRun(halfway);
    expect(paused.playing).toBe(false);
    expect(tickFoldRun(paused, 1000)).toBe(paused);
    const resumed = toggleFoldRun(paused);
    expect(resumed).toEqual({ ...halfway, playing: true });
    // Paused on the way back, it keeps heading back.
    const returning = tickFoldRun(toggleFoldRun(playOut(toggleFoldRun(single()))), 200);
    const pausedBack = toggleFoldRun(returning);
    expect(toggleFoldRun(pausedBack).legs[0]?.heading).toBe('unfold');
  });

  it('comes to rest exactly at the ends, never past them', () => {
    const over = tickFoldRun(toggleFoldRun(single()), FOLD_DURATION_MS * 3);
    expect(over.at).toBe(1);
    expect(over.playing).toBe(false);
    const under = tickFoldRun(
      {
        ...runAtRest([{ flap: 0, heading: 'unfold', holdMs: 0, ...FOLD_PACE }]),
        at: 0.1,
        playing: true,
      },
      FOLD_DURATION_MS
    );
    expect(under.at).toBe(0);
    expect(under.playing).toBe(false);
  });
});

describe('a twin card', () => {
  it('folds the first, holds, unfolds it, then folds the second and rests there', () => {
    expect(foldLegs(2).map((leg) => `${leg.flap}:${leg.heading}`)).toEqual([
      '0:fold',
      '0:unfold',
      '1:fold',
    ]);
    let run = toggleFoldRun(twin());
    const seen: string[] = [];
    let t = 0;
    while (run.playing && t < 20_000) {
      run = tickFoldRun(run, 25);
      t += 25;
      const pose = runPose(run);
      const mark = pose ? `${pose.flap}:${pose.angle > 3 ? 'over' : 'up'}` : 'flat';
      if (seen[seen.length - 1] !== mark) seen.push(mark);
    }
    expect(seen).toEqual(['0:up', '0:over', '0:up', 'flat', '1:up', '1:over']);
    expect(isFolded(run)).toBe(true);
    expect(runPose(run)).toEqual({ flap: 1, angle: Math.PI, press: 1 });
    // Long enough for three legs and one hold, and not much longer.
    expect(t).toBeGreaterThan(3 * FOLD_DURATION_MS + TWIN_HOLD_MS - 100);
    expect(t).toBeLessThan(3 * FOLD_DURATION_MS + TWIN_HOLD_MS + 200);
    // Rested folded on the second flap, Play unfolds that flap alone…
    const back = toggleFoldRun(run);
    expect(back.legs).toEqual([{ flap: 1, heading: 'unfold', holdMs: 0, ...FOLD_PACE }]);
    const flat = playOut(back);
    expect(isFlat(flat)).toBe(true);
    // …and flat again, Play runs the whole card forwards.
    expect(toggleFoldRun(flat).legs).toEqual(foldLegs(2));
  });

  it('holds the landing before unfolding', () => {
    const landed = tickFoldRun(toggleFoldRun(twin()), FOLD_DURATION_MS);
    expect(landed.at).toBe(1);
    expect(landed.holdLeft).toBe(TWIN_HOLD_MS);
    expect(landed.playing).toBe(true);
    const still = tickFoldRun(landed, TWIN_HOLD_MS / 2);
    expect(still.at).toBe(1);
    expect(still.leg).toBe(0);
    const moving = tickFoldRun(still, TWIN_HOLD_MS);
    expect(moving.leg).toBe(1);
    expect(moving.at).toBe(1);
  });
});

describe('snapFoldRun', () => {
  it('jumps to the run’s end without playing, and to the next run’s end after that', () => {
    const folded = snapFoldRun(single());
    expect(isFolded(folded)).toBe(true);
    expect(folded.playing).toBe(false);
    const flat = snapFoldRun(folded);
    expect(isFlat(flat)).toBe(true);
    // A twin snaps to its end: the second flap folded.
    const snapped = snapFoldRun(twin());
    expect(isFolded(snapped)).toBe(true);
    expect(runPose(snapped)?.flap).toBe(1);
    // Paused partway, it finishes the run it was on.
    const partway = { ...toggleFoldRun(single()), at: 0.4, playing: false };
    expect(isFolded(snapFoldRun(partway))).toBe(true);
  });
});

describe('poseAt', () => {
  it('swings first and presses after, easing at both ends', () => {
    expect(poseAt(0)).toEqual({ angle: 0, press: 0 });
    const early = poseAt(0.1);
    expect(early.angle).toBeGreaterThan(0);
    expect(early.angle).toBeLessThan((Math.PI * 0.1) / FOLD_SWING_SHARE);
    expect(early.press).toBe(0);
    expect(poseAt(FOLD_SWING_SHARE)).toEqual({ angle: Math.PI, press: 0 });
    const pressing = poseAt((1 + FOLD_SWING_SHARE) / 2);
    expect(pressing.angle).toBe(Math.PI);
    expect(pressing.press).toBeGreaterThan(0.5);
    expect(pressing.press).toBeLessThan(1);
    expect(poseAt(1)).toEqual({ angle: Math.PI, press: 1 });
  });

  it('is monotone in both phases', () => {
    let last = poseAt(0);
    for (let i = 1; i <= 100; i += 1) {
      const next = poseAt(i / 100);
      expect(next.angle).toBeGreaterThanOrEqual(last.angle);
      expect(next.press).toBeGreaterThanOrEqual(last.press);
      last = next;
    }
  });

  it('rolls a turn-over over the whole leg at its own pace, easing gently', () => {
    // No press at the end of a roll: the sheet is still turning where a flap
    // would be pressing, and lands flat at the very end.
    expect(poseAt(0.9).angle).toBe(Math.PI);
    expect(poseAt(0.9, true).angle).toBeLessThan(Math.PI);
    expect(poseAt(0.9, true).press).toBe(0);
    expect(poseAt(1, true)).toEqual({ angle: Math.PI, press: 0 });
    // The sine ease: symmetric, and gentler through the middle than the cubic.
    expect(easeInOutSine(0.5)).toBeCloseTo(0.5);
    expect(easeInOutSine(0.25)).toBeCloseTo((1 - Math.SQRT1_2) / 2);
    expect(easeInOutSine(0.75)).toBeCloseTo(1 - easeInOutSine(0.25));
    expect(easeInOutSine(0.6) - easeInOutSine(0.4)).toBeLessThan(easeInOut(0.6) - easeInOut(0.4));
    // A whole leg of roll, timed by its pace, and the way back the same.
    const over = runAtRest(foldLegs(1, TURN_OVER_PACE));
    const atFoldTime = tickFoldRun(toggleFoldRun(over), FOLD_DURATION_MS);
    expect(atFoldTime.playing).toBe(true);
    expect(runPose(atFoldTime)?.angle).toBeLessThan(Math.PI);
    const landed = tickFoldRun(atFoldTime, TURN_OVER_DURATION_MS - FOLD_DURATION_MS);
    expect(isFolded(landed)).toBe(true);
    expect(unfoldingLegs(landed.forwards)[0]).toMatchObject(TURN_OVER_PACE);
  });
});

describe('a scrubber', () => {
  /** Fold, hold, unfold: a precrease's legs, whose timeline has a hold in it. */
  const foldBack = () =>
    runAtRest([
      { flap: 0, heading: 'fold', holdMs: 400, ...FOLD_PACE },
      { flap: 0, heading: 'unfold', holdMs: 0, ...FOLD_PACE },
    ]);
  const total = 2 * FOLD_DURATION_MS + 400;

  it('reads a run’s progress by the time it has played, holds included', () => {
    const run = foldBack();
    expect(runProgress(run)).toBe(0);
    const going = toggleFoldRun(run);
    expect(runProgress(tickFoldRun(going, FOLD_DURATION_MS / 2))).toBeCloseTo(
      FOLD_DURATION_MS / 2 / total,
      9
    );
    // A tick that ends a leg starts its hold; the next one runs the hold down.
    const landed = tickFoldRun(going, FOLD_DURATION_MS);
    expect(runProgress(landed)).toBeCloseTo(FOLD_DURATION_MS / total, 9);
    const holding = tickFoldRun(landed, 100);
    expect(holding.holdLeft).toBe(300);
    expect(runProgress(holding)).toBeCloseTo((FOLD_DURATION_MS + 100) / total, 9);
    const back = tickFoldRun(tickFoldRun(holding, 300), FOLD_DURATION_MS / 4);
    expect(back.leg).toBe(1);
    expect(runProgress(back)).toBeCloseTo((FOLD_DURATION_MS * 1.25 + 400) / total, 9);
    expect(runProgress(playOut(going))).toBe(1);
  });

  it('puts a run where its progress says, paused, and plays on from there', () => {
    const run = foldBack();
    for (const progress of [0, 0.1, 0.3, 0.45, 0.5, 0.62, 0.9, 1]) {
      const sought = seekFoldRun(toggleFoldRun(run), progress);
      expect(sought.playing).toBe(false);
      expect(runProgress(sought)).toBeCloseTo(progress, 9);
    }
    // Inside the hold: folded, with the rest of the hold still to come.
    const held = seekFoldRun(run, (FOLD_DURATION_MS + 100) / total);
    expect(held).toMatchObject({ leg: 0, at: 1, holdLeft: 300 });
    // The hold's end is the next leg's start.
    expect(seekFoldRun(run, (FOLD_DURATION_MS + 400) / total)).toMatchObject({
      leg: 1,
      at: 1,
      holdLeft: 0,
    });
    // Resumed, it plays out the rest of its time and no more.
    const halfway = seekFoldRun(run, 0.5);
    const resumed = toggleFoldRun(halfway);
    expect(resumed.playing).toBe(true);
    expect(isComplete(tickFoldRun(resumed, total / 2 - 1))).toBe(false);
    expect(isComplete(playOut(resumed, 1, total / 2 + 5))).toBe(true);
  });

  it('seeks to either end, and clamps past them', () => {
    const run = single();
    expect(seekFoldRun(run, 0)).toMatchObject({ leg: 0, at: 0, playing: false });
    expect(isFlat(seekFoldRun(run, -1))).toBe(true);
    const end = seekFoldRun(run, 2);
    expect(isComplete(end)).toBe(true);
    expect(isFolded(end)).toBe(true);
    // Played through and sought back to the start, Play folds again.
    expect(toggleFoldRun(seekFoldRun(end, 0)).legs[0]?.heading).toBe('fold');
  });

  it('seeks a run playing back on its forwards legs', () => {
    const folded = playOut(toggleFoldRun(single()));
    const back = tickFoldRun(toggleFoldRun(folded), FOLD_DURATION_MS / 2);
    expect(back.legs[0]?.heading).toBe('unfold');
    const sought = seekFoldRun(back, 0.25);
    expect(sought.legs).toBe(sought.forwards);
    expect(sought.at).toBeCloseTo(0.25, 9);
  });
});

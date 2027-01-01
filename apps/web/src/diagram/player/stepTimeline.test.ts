import { describe, expect, it } from 'vitest';
import { flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import { legOf } from '../../fold/video/foldVideoPaper.fixtures';
import { FOLD_VIDEO_UNMOVED_MS } from '../../fold/video/foldVideoPlan';
import { drawingOf, lineAt, recordedStrip, stepOf, STRIP } from './recordedDiagram.testSupport';
import { stepMomentAt, stepParts, stepTimeline } from './stepTimeline';

const { steps } = recordedStrip();
const timelines = steps.map(stepTimeline);
const at = (step: number, folded: number) =>
  stepMomentAt(step, steps[step]!, timelines[step]!, folded);

describe('what can be done with a step', () => {
  it('goes by what is known of its paper', () => {
    expect(timelines.map(({ motion }) => motion)).toEqual([
      'moves',
      'moves',
      'still',
      'jumps',
      'picture',
    ]);
  });

  it('gives each of its folds as long as it takes, and a while before and after for its marks and layers', () => {
    const { lead, tail, legs } = timelines[STRIP.folds]!;
    expect(legs).toEqual([{ from: lead, to: expect.closeTo(1 - tail), ms: 1000 }]);
    const parts = stepParts(timelines[STRIP.folds]!);
    expect(parts.map(({ isFold }) => isFold)).toEqual([false, true, false]);
    // Each is as much of the whole as it takes of its time.
    const whole = parts.reduce((sum, { ms }) => sum + ms, 0);
    for (const { from, to, ms } of parts) expect(to - from).toBeCloseTo(ms / whole);
    expect([parts[0]!.from, parts[2]!.to]).toEqual([0, 1]);
  });

  it('has nothing before or after a turn', () => {
    expect(stepParts(timelines[STRIP.turns]!)).toEqual([
      { from: 0, to: 1, ms: 1000, isFold: true },
    ]);
  });

  it('ends with its last fold where no layers open after it, to the last digit', () => {
    const leg = legOf({ paper: flapOver(3) });
    const drawing = drawingOf([lineAt(0.6)]);
    // Added up in another order, these come to a hair more.
    for (const folds of [
      [840, FOLD_VIDEO_UNMOVED_MS],
      [FOLD_VIDEO_UNMOVED_MS, 840],
    ]) {
      const step = stepOf({ legs: [leg, leg], words: '' }, { folds, drawing });
      expect(stepTimeline(step).legs.at(-1)!.to).toBe(1);
    }
  });

  it('shortens a fold that is not shown among others that are', () => {
    const paper = flapOver(3);
    const legs = [legOf({ paper }), legOf({ cut: 'other_paper', paper })];
    const { motion, legs: times } = stepTimeline(
      stepOf({ legs, words: '' }, { folds: [1400, 1400] })
    );
    expect(motion).toBe('moves');
    expect(times.map(({ ms }) => ms)).toEqual([1400, 560]);
  });
});

describe('a step as it is folded', () => {
  const { lead, tail } = timelines[STRIP.folds]!;

  it('starts as its author drew it, and ends with its layers open', () => {
    expect(at(STRIP.folds, 0)).toMatchObject({ marks: 1, open: 1, progress: 0 });
    expect(at(STRIP.folds, 1)).toMatchObject({ marks: 0, open: 1, progress: 1 });
  });

  it('has its marks gone before its layers close, and both before its paper moves', () => {
    const late = at(STRIP.folds, 0.7 * lead);
    expect(late.marks).toBeCloseTo(0);
    expect(late.open).toBeGreaterThan(0.1);
    expect(late.progress).toBe(0);
    expect(at(STRIP.folds, lead)).toMatchObject({ marks: 0, open: 0, progress: 0 });
  });

  it('is half folded half way through its fold', () => {
    const middle = (lead + 1 - tail) / 2;
    expect(at(STRIP.folds, middle)).toMatchObject({ open: 0, progress: expect.closeTo(0.5) });
  });

  it('only turns for a turn, which has no marks', () => {
    expect(at(STRIP.turns, 0.3)).toMatchObject({ marks: 0, open: 1, progress: 0.3 });
  });

  it('is before or after where nothing is known of what is between', () => {
    expect(at(STRIP.jumps, 0.4)).toMatchObject({ marks: 1, progress: 0 });
    expect(at(STRIP.jumps, 0.5)).toMatchObject({ marks: 0, progress: 1 });
  });

  it('stays as it is where nothing is done to it', () => {
    expect(at(STRIP.stands, 0.8)).toMatchObject({ marks: 1, open: 1, progress: 0 });
  });
});

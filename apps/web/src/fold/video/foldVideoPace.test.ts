import { describe, expect, it } from 'vitest';
import { foldHomeRotation } from '../canvas/placed/foldPlacedCamera';
import { isSameFoldRotation } from '../canvas/placed/foldPlacedViews';
import { precreaseAt, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp, FoldRepeatOp } from '../document/foldSequenceDocument';
import type { FoldMotionLeg } from '../engine/foldEngineMotionWire';
import { foldVideoFolds, foldVideoPace, foldVideoUnmoved } from './foldVideoPace';
import { BACK, FRONT, legOf, paperOf } from './foldVideoPaper.fixtures';
import { FOLD_VIDEO_BETWEEN_MS } from './foldVideoPlan';

const pinch: FoldOp = {
  ...precreaseAt(0.5),
  extent: { kind: 'pinch', at: { kind: 'point', at: [0.5, 0.5] }, length: 1 / 16 },
};
const segment: FoldOp = {
  ...precreaseAt(0.5),
  extent: {
    kind: 'segment',
    from: { kind: 'point', at: [0, 0.5] },
    to: { kind: 'point', at: [0.5, 0.5] },
  },
};
const pleat: FoldOp = {
  kind: 'pleat',
  line: valleyAt(0.6).line,
  second: valleyAt(0.7).line,
  seed: { scope: 'all' },
};
const reverse: FoldOp = {
  kind: 'inside-reverse',
  line: valleyAt(0.5).line,
  seed: { scope: 'all' },
};

function repeatOf(...ops: FoldOp[]): FoldRepeatOp {
  return {
    kind: 'repeat',
    source: { first: 'a', last: 'b', revision: 'r' },
    parentState: 's',
    axis: { n: [1, 0], d: 0.5 },
    steps: ops.map((op, k) => ({ op, expect: 'e', sourceStep: `s${k}` })),
  };
}

const played = (lengths: readonly number[]) =>
  lengths.reduce((sum, length) => sum + length, 0) + FOLD_VIDEO_BETWEEN_MS * (lengths.length - 1);

describe('foldVideoPace', () => {
  it('plays a fold once, and a fold and unfold there and back', () => {
    expect(foldVideoPace(valleyAt(0.5))).toHaveLength(1);
    expect(foldVideoPace(precreaseAt(0.5))).toHaveLength(2);
  });

  it('plays a pleat as the one fold it moves as', () => {
    expect(foldVideoPace(pleat)).toHaveLength(1);
  });

  it('plays a crease along part of a line there and back too, quicker than a whole one', () => {
    for (const partial of [pinch, segment]) expect(foldVideoPace(partial)).toEqual([750, 750]);
    expect(foldVideoPace(precreaseAt(0.5))).toEqual([950, 950]);
  });

  it('gives a reverse fold longer than a plain one', () => {
    expect(foldVideoPace(reverse)[0]).toBeGreaterThan(foldVideoPace(valleyAt(0.5))[0]!);
  });

  it('plays each fold of a short Repeat at its own length', () => {
    expect(foldVideoPace(repeatOf(valleyAt(0.5), precreaseAt(0.4)))).toEqual([
      ...foldVideoPace(valleyAt(0.5)),
      ...foldVideoPace(precreaseAt(0.4)),
    ]);
  });

  it('plays the folds of a Repeat inside a Repeat in their place', () => {
    const [crease, fold] = [foldVideoPace(pinch), foldVideoPace(valleyAt(0.5))];
    expect(foldVideoPace(repeatOf(repeatOf(pinch), valleyAt(0.4)))).toEqual([...crease, ...fold]);
    expect(foldVideoPace(repeatOf(valleyAt(0.4), repeatOf(pinch)))).toEqual([...fold, ...crease]);
  });

  it('quickens the folds of a long Repeat alike, to play within four seconds', () => {
    const nested = repeatOf(reverse, repeatOf(reverse, precreaseAt(0.5)), valleyAt(0.5));
    const lengths = foldVideoPace(nested);
    const own = [reverse, reverse, precreaseAt(0.5), valleyAt(0.5)].flatMap(foldVideoPace);
    expect(lengths).toHaveLength(own.length);
    expect(played(lengths)).toBeCloseTo(4000, 6);
    lengths.forEach((length, k) => expect(length / own[k]!).toBeCloseTo(lengths[0]! / own[0]!, 12));
  });

  it('still shows every fold of a very long Repeat', () => {
    const lengths = foldVideoPace(repeatOf(...Array.from({ length: 60 }, () => valleyAt(0.5))));
    expect(lengths).toHaveLength(60);
    // Four pictures of the file at the normal speed.
    expect(Math.min(...lengths)).toBeGreaterThan((4 * 1000) / 30);
  });
});

describe('foldVideoFolds', () => {
  const paper = paperOf([
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ],
  ]);
  const moves = legOf({ paper });
  const cuts = legOf({ paper, cut: 'no_path' });

  it('plays each fold that moves at its own length', () => {
    expect(foldVideoFolds(valleyAt(0.5), [moves])).toEqual({
      legs: [moves],
      folds: foldVideoPace(valleyAt(0.5)),
    });
    expect(foldVideoFolds(precreaseAt(0.5), [moves, moves]).folds).toEqual([950, 950]);
  });

  it('gives a fold that cuts to its result longer, and one that is long already no less', () => {
    expect(foldVideoFolds(valleyAt(0.5), [cuts]).folds).toEqual([2200]);
    expect(foldVideoFolds(reverse, [cuts]).folds).toEqual(foldVideoPace(reverse));
    expect(foldVideoFolds(precreaseAt(0.5), [cuts, moves]).folds).toEqual([1500, 950]);
  });

  it('gives a change nobody has a fold for as long as an imported pattern', () => {
    expect(foldVideoFolds(null, [moves])).toEqual({ legs: [moves], folds: [1900] });
    expect(foldVideoFolds(null, [cuts]).folds).toEqual([2200]);
  });

  it('gives what changes without the paper moving a single picture', () => {
    expect(foldVideoUnmoved(moves)).toEqual({ legs: [moves], folds: [1000 / 30] });
  });

  it('quickens the folds of a long Repeat, those that cut among them, to its four seconds', () => {
    const op = repeatOf(valleyAt(0.5), valleyAt(0.5), valleyAt(0.5), valleyAt(0.5));
    const { folds } = foldVideoFolds(op, [cuts, moves, cuts, moves]);
    expect(played(folds)).toBeCloseTo(4000, 6);
    expect(folds[0]! / folds[1]!).toBeCloseTo(2200 / 1050, 9);
  });

  it('makes a fold that also turns the model first, and turns it after', () => {
    const both = legOf({ paper, start_view: FRONT, goal_view: BACK });
    const { legs, folds } = foldVideoFolds(valleyAt(0.5), [both]);
    const [fold, turn] = legs as [FoldMotionLeg, FoldMotionLeg];
    expect(folds).toEqual([1050, 1400]);
    expect(fold).toMatchObject({ paper, start_view: FRONT });
    expect(isSameFoldRotation(foldHomeRotation(fold.goal_view), foldHomeRotation(FRONT))).toBe(
      true
    );
    expect(turn).toMatchObject({ paper: null, cut: null, landing: null, goal_view: BACK });
    expect(turn.start_view).toBe(fold.goal_view);
  });

  it('does not take paper whose own frame turns for a model that does', () => {
    // Half a turn about the vertical: the state's frame lies face down in the one before it.
    const landing: FoldMotionLeg['landing'] = {
      r: [
        [-1, 0, 0],
        [0, 1, 0],
        [0, 0, -1],
      ],
      t: [1, 0, 0],
    };
    const leg = legOf({ paper, landing, start_view: FRONT, goal_view: BACK });
    expect(foldVideoFolds(valleyAt(0.5), [leg])).toEqual({ legs: [leg], folds: [1050] });
  });

  it('leaves a step that only turns the model as it is', () => {
    const turn = legOf({ start_view: FRONT, goal_view: BACK });
    expect(foldVideoFolds({ kind: 'turn', axis: 'vertical' }, [turn])).toEqual({
      legs: [turn],
      folds: [1400],
    });
  });

  it('refuses a motion it has no lengths for', () => {
    expect(() => foldVideoFolds(precreaseAt(0.5), [moves])).toThrow(RangeError);
  });
});

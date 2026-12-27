import { describe, expect, it } from 'vitest';
import { precreaseAt, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { recognisedMoves } from './recognisedMoves';
import type { RecognisedStep } from './stepRecogniser';

const at = (id: number) => ({ generation: 1, id });
const [BEFORE, OWN, START] = [at(1), at(2), at(3)];
const [ONE, TWO] = [valleyAt(0.25), valleyAt(0.5)];

/** A step that made `ops`, one after another: the first in state 10, the next in 11. */
const step = (
  done: RecognisedStep['done'],
  ops: FoldOp[],
  start: RecognisedStep['start'] = null
) => ({
  done,
  state: OWN,
  start,
  folds: ops.map((op, k) => ({ op, choices: {}, state: at(10 + k) })),
});

describe('how the paper gets to a step', () => {
  it('is fold by fold, the last one to the step’s own paper', () => {
    expect(recognisedMoves(BEFORE, step('folded', [ONE, TWO]))).toEqual([
      { op: ONE, from: BEFORE, to: at(10) },
      { op: TWO, from: at(10), to: OWN },
    ]);
  });

  it('starts where the step does, once what nobody saw is put right', () => {
    expect(recognisedMoves(BEFORE, step('folded', [ONE], START))).toEqual([
      { op: ONE, from: START, to: OWN },
    ]);
    expect(recognisedMoves(BEFORE, step('undone', [ONE], START))).toEqual([
      { op: ONE, from: START, to: OWN },
    ]);
    expect(recognisedMoves(BEFORE, step('unknown', [], START))).toEqual([
      { op: null, from: START, to: OWN },
    ]);
  });

  it('is there and back for a crease, which stays where it was landed', () => {
    const [first, second] = [precreaseAt(0.25), precreaseAt(0.5)];
    expect(recognisedMoves(BEFORE, step('creased', [first, second]))).toEqual([
      { op: first, from: BEFORE, to: at(10) },
      { op: second, from: at(10), to: at(11) },
    ]);
  });

  it('is back through what was unfolded, the last fold first', () => {
    // They were found the other way round: from the step’s own paper to the one before.
    expect(recognisedMoves(BEFORE, step('undone', [ONE, TWO]))).toEqual([
      { op: TWO, from: BEFORE, to: at(10) },
      { op: ONE, from: at(10), to: OWN },
    ]);
  });

  it('is in one go where nobody knows what was done, and none where nothing was', () => {
    expect(recognisedMoves(BEFORE, step('unknown', []))).toEqual([
      { op: null, from: BEFORE, to: OWN },
    ]);
    expect(recognisedMoves(BEFORE, step('nothing', []))).toEqual([]);
  });
});

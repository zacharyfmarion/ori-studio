import { describe, expect, it } from 'vitest';
import { precreaseAt, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { recognisedMoves } from './recognisedMoves';
import type { RecognisedFold, RecognisedStep } from './stepRecogniser';

const at = (id: number) => ({ generation: 1, id });
const [BEFORE, OWN, START] = [at(1), at(2), at(3)];

/** `op` as it landed in the state `id`. */
const landed = (op: FoldOp, id: number) =>
  ({ op, choices: {}, report: null, state: at(id) }) as unknown as RecognisedFold;

const [ONE, TWO] = [landed(valleyAt(0.25), 10), landed(valleyAt(0.5), 11)];

/** A step that made these folds, one after another. */
const step = (
  done: RecognisedStep['done'],
  folds: RecognisedFold[],
  start: RecognisedStep['start'] = null
) => ({ done, state: OWN, start, folds });

describe('how the paper gets to a step', () => {
  it('is fold by fold, the last one to the step’s own paper', () => {
    expect(recognisedMoves(BEFORE, step('folded', [ONE, TWO]))).toEqual([
      { fold: ONE, undoes: false, from: BEFORE, to: at(10) },
      { fold: TWO, undoes: false, from: at(10), to: OWN },
    ]);
  });

  it('starts where the step does, once what nobody saw is put right', () => {
    expect(recognisedMoves(BEFORE, step('folded', [ONE], START))).toEqual([
      { fold: ONE, undoes: false, from: START, to: OWN },
    ]);
    expect(recognisedMoves(BEFORE, step('undone', [ONE], START))).toEqual([
      { fold: ONE, undoes: true, from: START, to: OWN },
    ]);
    expect(recognisedMoves(BEFORE, step('unknown', [], START))).toEqual([
      { fold: null, undoes: false, from: START, to: OWN },
    ]);
  });

  it('is there and back for a crease, which stays where it was landed', () => {
    const [first, second] = [landed(precreaseAt(0.25), 10), landed(precreaseAt(0.5), 11)];
    expect(recognisedMoves(BEFORE, step('creased', [first, second]))).toEqual([
      { fold: first, undoes: false, from: BEFORE, to: at(10) },
      { fold: second, undoes: false, from: at(10), to: at(11) },
    ]);
  });

  it('is back through what was unfolded, the last fold first', () => {
    // They were found the other way round: from the step’s own paper to the one before.
    expect(recognisedMoves(BEFORE, step('undone', [ONE, TWO]))).toEqual([
      { fold: TWO, undoes: true, from: BEFORE, to: at(10) },
      { fold: ONE, undoes: true, from: at(10), to: OWN },
    ]);
  });

  it('is in one go where nobody knows what was done, and none where nothing was', () => {
    expect(recognisedMoves(BEFORE, step('unknown', []))).toEqual([
      { fold: null, undoes: false, from: BEFORE, to: OWN },
    ]);
    expect(recognisedMoves(BEFORE, step('nothing', []))).toEqual([]);
  });
});

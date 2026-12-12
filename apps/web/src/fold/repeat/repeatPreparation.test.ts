import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type {
  FoldChoices,
  FoldCompletionChoice,
  FoldOp,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import {
  ANALYSIS_REFUSED,
  offeredFlap,
  offeredOpening,
  reverseAsked,
} from '../engine/foldReverseAsked.fixtures';
import type { RepeatMirrored } from './repeatOperation';
import { mirrorVariants } from './repeatPreparation';
import type { RepeatState } from './repeatState';

/*
 * A reverse fold's openings behind, over a stand-in engine: the target's two
 * halves, faces 1 (left) and 2 (right), and a tip that opens either way.
 */

const P = (x: number, y: number): Point => ({ x, y });
const TARGET = {
  faces: [
    { id: 1, ring: [P(0, 0), P(0.5, 0), P(0.5, 1), P(0, 1)] },
    { id: 2, ring: [P(0.5, 0), P(1, 0), P(1, 1), P(0.5, 1)] },
  ],
} as unknown as RepeatState;
const REVERSE: FoldOp = {
  kind: 'inside-reverse',
  line: { via: 'crease', at: [0.5, 0.5] },
  seed: { scope: 'all' },
};
/** The mirrored source's upper block, by its witness: in the target's left half. */
const LEFT_MIDDLE: SheetPoint = [0.25, 0.5];
const ANSWER = reverseAsked(
  [1, 2],
  [
    offeredFlap(0, [
      offeredOpening([2], [1], [[0.75, 0.5]]),
      offeredOpening([1], [2], [[0.25, 0.5]]),
    ]),
  ]
);

function engineAnswering(answer = ANSWER) {
  const asks: (FoldChoices | undefined)[] = [];
  const engine = {
    compoundAnalysis(_state: number, _op: unknown, choices?: FoldChoices) {
      asks.push(choices);
      return answer;
    },
  } as unknown as FoldEngineCompoundCalls;
  return { engine, asks };
}

describe('mirrorVariants: a reverse fold’s openings behind', () => {
  it('adds the one opening whose lower block holds the mirrored upper block, asked with the other choices', () => {
    const { engine, asks } = engineAnswering();
    const completion: FoldCompletionChoice = { faces: [], orders: [] };
    const predicted: RepeatMirrored = {
      op: REVERSE,
      choices: { opening: [{ upper: [LEFT_MIDDLE] }], completion },
    };
    expect(mirrorVariants(engine, 4, TARGET, predicted, 'behind')).toEqual([
      predicted,
      { op: REVERSE, choices: { completion, opening: [{ upper: [[0.75, 0.5]] }] } },
    ]);
    expect(asks).toEqual([{ completion }]);
  });

  it('adds none for a step storing no opening, on the same side, or when the engine refuses', () => {
    const stored: RepeatMirrored = {
      op: REVERSE,
      choices: { opening: [{ upper: [LEFT_MIDDLE] }] },
    };
    const none = engineAnswering();
    expect(mirrorVariants(none.engine, 4, TARGET, { op: REVERSE }, 'behind')).toEqual([
      { op: REVERSE },
    ]);
    expect(mirrorVariants(none.engine, 4, TARGET, stored, 'same')).toEqual([stored]);
    expect(none.asks).toEqual([]);
    const refused = engineAnswering(ANALYSIS_REFUSED);
    expect(mirrorVariants(refused.engine, 4, TARGET, stored, 'behind')).toEqual([stored]);
    expect(refused.asks).toEqual([undefined]);
  });
});

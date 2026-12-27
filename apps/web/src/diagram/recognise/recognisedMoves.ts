/**
 * How the paper gets from the state before a recognised step to the step's own:
 * its folds one after another, each as a move from state to state.
 *
 * Pure.
 */
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import type { FoldEngineStateHandle } from '../../fold/engine/foldEnginePort';
import type { RecognisedStep } from './stepRecogniser';

export interface RecognisedMove {
  /** The fold it makes, or undoes; null where nobody knows what was done. */
  op: FoldOp | null;
  from: FoldEngineStateHandle;
  to: FoldEngineStateHandle;
}

export function recognisedMoves(
  from: FoldEngineStateHandle,
  { state, start, done, folds }: Pick<RecognisedStep, 'state' | 'start' | 'done' | 'folds'>
): RecognisedMove[] {
  const first = start ?? from;
  if (done === 'unknown') return [{ op: null, from: first, to: state }];
  const last = folds.length - 1;
  if (done === 'undone') {
    // They were found the other way round, from the step's own state back.
    const undone = folds.map(({ op, state: folded }, k) => ({
      op,
      from: k === last ? first : folded,
      to: k === 0 ? state : folds[k - 1]!.state,
    }));
    return undone.reverse();
  }
  return folds.map(({ op, state: folded }, k) => ({
    op,
    from: k === 0 ? first : folds[k - 1]!.state,
    // The last fold leaves the step's own paper, which has creases that no fold made too. A precrease
    // is there and back, so it stays where the engine landed it.
    to: k === last && done === 'folded' ? state : folded,
  }));
}

/**
 * How the paper gets from the state before a recognised step to the step's own:
 * its folds one after another, each as a move from state to state.
 *
 * Pure.
 */
import type { FoldEngineStateHandle } from '../../fold/engine/foldEnginePort';
import type { RecognisedFold, RecognisedStep } from './stepRecogniser';

export interface RecognisedMove {
  /**
   * The fold it makes, or undoes, as it was landed: what its arrows and its
   * words are made of. Null where nobody knows what was done.
   */
  fold: RecognisedFold | null;
  /** The fold leads the other way, and this takes it out again. */
  undoes: boolean;
  /** Where the paper is before and after: of the step's own pattern once the last fold is made, not as that was landed. */
  from: FoldEngineStateHandle;
  to: FoldEngineStateHandle;
}

export function recognisedMoves(
  from: FoldEngineStateHandle,
  { state, start, done, folds }: Pick<RecognisedStep, 'state' | 'start' | 'done' | 'folds'>
): RecognisedMove[] {
  const first = start ?? from;
  if (done === 'unknown') return [{ fold: null, undoes: false, from: first, to: state }];
  const last = folds.length - 1;
  if (done === 'undone') {
    // They were found the other way round, from the step's own state back.
    const undone = folds.map((fold, k) => ({
      fold,
      undoes: true,
      from: k === last ? first : fold.state,
      to: k === 0 ? state : folds[k - 1]!.state,
    }));
    return undone.reverse();
  }
  return folds.map((fold, k) => ({
    fold,
    undoes: false,
    from: k === 0 ? first : folds[k - 1]!.state,
    // The last fold leaves the step's own paper, which has creases that no fold made too. A precrease
    // is there and back, so it stays where the engine landed it.
    to: k === last && done === 'folded' ? state : fold.state,
  }));
}

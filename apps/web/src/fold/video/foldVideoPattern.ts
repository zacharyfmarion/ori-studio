/**
 * The crease pattern of a step, as a video draws it above the model: front side
 * up, the way the sheet lies in Fold, with the step's own creases as the
 * instruction and every earlier one in the pen of what it is.
 */
import type { PaperScene } from '../../lib/paper/paperScene';
import type { FoldOp } from '../document/foldSequenceDocument';
import type { FoldStateScene, FoldStateSummary } from '../engine/foldEngineWire';

/** A state, as a crease pattern is read off it. */
export interface FoldVideoPatternState {
  scene: FoldStateScene;
  summary: Pick<FoldStateSummary, 'step' | 'sheet'>;
}

/** The pattern of `after`, which `ops` folded `before` to: one state twice, and no ops, for a step that folds nothing. */
export function foldVideoPatternOf(
  _before: FoldVideoPatternState,
  _after: FoldVideoPatternState,
  _ops: readonly FoldOp[]
): PaperScene {
  throw new Error('Not built yet.');
}

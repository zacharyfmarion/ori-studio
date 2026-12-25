/**
 * The crease pattern of a step, as a video draws it above the model: front side
 * up, the way the sheet lies in Fold, with the step's own creases as the
 * instruction and every earlier one in the pen of what it is.
 */
import type { PaperScene } from '../../lib/paper/paperScene';
import { creasePatternPaperScene, FOLD_PANE_DISPLAY_DEFAULT } from '../canvas/foldPaneScenes';
import type { FoldOp } from '../document/foldSequenceDocument';
import type { FoldStateScene, FoldStateSummary } from '../engine/foldEngineWire';
import { collapseCreases, isCollapse } from '../sequence/foldCreaseCoverage';

/** A state, as a crease pattern is read off it. */
export interface FoldVideoPatternState {
  scene: FoldStateScene;
  summary: Pick<FoldStateSummary, 'step' | 'sheet'>;
}

/**
 * The pattern of `after`, which `ops` folded `before` to: one state twice, and
 * no ops, for a step that folds nothing. The step's own creases are those it
 * folds, along one the paper had already as well, and those it makes and leaves
 * flat.
 */
export function foldVideoPatternOf(
  before: FoldVideoPatternState,
  { scene, summary }: FoldVideoPatternState,
  ops: readonly FoldOp[]
): PaperScene {
  const made = { step: summary.step, since: before.summary.step };
  let creases = collapseCreases(before.scene, scene, made);
  // The engine dates every crease of an imported pattern as the step's: there, only what it folds tells.
  if (!ops.some(isCollapse)) {
    const dates = new Map(scene.creases.map(({ id, made_at }) => [id, made_at]));
    creases = creases.map((crease) => ({
      ...crease,
      made_at: Math.max(crease.made_at, dates.get(crease.id) ?? 0),
    }));
  }
  return creasePatternPaperScene(
    { creases, crease_marks: scene.crease_marks },
    { ...made, display: FOLD_PANE_DISPLAY_DEFAULT, sheet: summary.sheet }
  );
}

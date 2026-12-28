/**
 * The crease pattern of a step, as a video draws it next to the model: front
 * side up, the way the sheet lies in Fold, with the step's own creases as the
 * instruction and every earlier one in the pen of what it is.
 */
import type { PaperScene } from '../../lib/paper/paperScene';
import { creasePatternPaperScene, FOLD_PANE_DISPLAY_DEFAULT } from '../canvas/foldPaneScenes';
import type {
  FoldSceneCreaseMark,
  FoldStateScene,
  FoldStateSummary,
} from '../engine/foldEngineWire';
import { HAIRLINE, uncoveredStretches, type Ends } from '../sequence/creaseStretches';
import { collapseCreases } from '../sequence/foldCreaseCoverage';

/** A crease, or what is left of one as a mark. */
type Dated = Ends & Pick<FoldSceneCreaseMark, 'made_at'>;

/** A state, as a crease pattern is read off it. */
export interface FoldVideoPatternState {
  scene: FoldStateScene;
  summary: Pick<FoldStateSummary, 'step' | 'sheet'>;
}

/**
 * The pattern of `after`, which a step folded `before` to: one state twice for
 * a step that folds nothing. The step's own creases are those it folds, along
 * one the paper had already as well, and those it makes and leaves flat.
 * `collapsed` are the states its collapses fold, in order.
 */
export function foldVideoPatternOf(
  before: FoldVideoPatternState,
  { scene, summary }: FoldVideoPatternState,
  collapsed: readonly FoldVideoPatternState[] = []
): PaperScene {
  const made = { step: summary.step, since: before.summary.step };
  // A collapse dates every crease as its own, and takes their dates off the ones it leaves as marks. So
  // of what lies flat in the end, the step's own is what it had made by each collapse, and what it has
  // made since the last.
  let { since } = made;
  const earlier: Dated[] = [];
  for (const { scene: folded, summary: at } of collapsed) {
    const lines = [...folded.creases, ...(folded.crease_marks ?? [])];
    earlier.push(...lines.filter(({ made_at }) => made_at > since));
    since = at.step + 1;
  }
  const isOwn = (line: Dated) => line.made_at > since || isCovered(line, earlier);
  const own = new Set(scene.creases.filter(isOwn).map(({ id }) => id));
  const pattern = {
    creases: collapseCreases(before.scene, scene, made).map((crease) =>
      own.has(crease.id) ? { ...crease, made_at: made.step } : crease
    ),
    crease_marks: scene.crease_marks?.map((mark) =>
      isOwn(mark) ? { ...mark, made_at: made.step } : mark
    ),
  };
  const display = FOLD_PANE_DISPLAY_DEFAULT;
  return creasePatternPaperScene(pattern, { ...made, display, sheet: summary.sheet });
}

/** Whether `others` lie along all of a line, which is more than a speck. */
const isCovered = (line: Ends, others: readonly Ends[]) =>
  uncoveredStretches(line, [], HAIRLINE).length > 0 &&
  uncoveredStretches(line, others, HAIRLINE).length === 0;

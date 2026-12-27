/**
 * Steps as somebody draws them who has no Fold sequence: each from the crease
 * pattern of what a sequence folds to, with the picture that has. So what was
 * done from one to the next is known, and any folds will do.
 */
import type { FoldScene, FoldStateSummary } from '../../fold/engine/foldEngineWire';
import type {
  DiagramCpDocumentAsset,
  DiagramFlatRender,
  DiagramScenePicture,
  DiagramStep,
} from '../document/diagramDocument';
import { createStep } from '../document/diagramDocument';
import { foldStepCapturedPicture, PATTERN_PER_SHEET_UNIT } from '../fold/foldStepPicture';
import {
  FLAT,
  patternAsset,
  sheetSource,
  type Drawn,
  type Pt,
} from '../foldLines/foldLines.fixtures';

export interface FoldedState {
  scene: FoldScene;
  summary: Pick<FoldStateSummary, 'step' | 'sheet'>;
}

/** The picture of a state of a square sheet, folded flat. */
export function pictureOfState(
  { scene, summary: { step, sheet } }: FoldedState,
  render: DiagramFlatRender = FLAT
): DiagramScenePicture {
  const input = { shown: scene, own: { scene, step, sheet }, moment: 'after' } as const;
  const captured = foldStepCapturedPicture(input, render);
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('a picture that is not kept as a scene');
  return captured.picture;
}

/** The crease pattern of a state of a square sheet, for a step to keep as its own. */
export function patternOfState(id: string, { scene }: FoldedState): DiagramCpDocumentAsset {
  const at = ({ x, y }: { x: number; y: number }): Pt => [x - 0.5, 0.5 - y];
  const creases = scene.creases.flatMap(({ kind, letter, from, to }): Drawn[] =>
    kind === 'border' ? [] : [[kind === 'fold' && letter ? letter : 'aux', at(from), at(to)]]
  );
  const marks = (scene.crease_marks ?? []).map(({ from, to }): Drawn => ['aux', at(from), at(to)]);
  return patternAsset(id, [...creases, ...marks], PATTERN_PER_SHEET_UNIT);
}

/** A step drawn from the pattern of a state, which it keeps under its own id. */
export const stepOfState = (
  id: string,
  state: FoldedState,
  render: DiagramFlatRender = FLAT
): DiagramStep => ({
  ...createStep(() => id),
  source: sheetSource(id, render, PATTERN_PER_SHEET_UNIT),
  picture: pictureOfState(state, render),
});

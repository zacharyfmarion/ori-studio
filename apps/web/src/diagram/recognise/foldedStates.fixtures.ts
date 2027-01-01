/**
 * Steps as somebody draws them who has no Fold sequence: each from the crease
 * pattern of what a sequence folds to, with the picture that has. So what was
 * done from one to the next is known, and any folds will do.
 */
import type { FoldScene, FoldStateSummary } from '../../fold/engine/foldEngineWire';
import type { PreparedConnectedSpread } from '../../layer-spread/connectedScene';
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
  render: DiagramFlatRender = FLAT,
  connected?: PreparedConnectedSpread
): DiagramScenePicture {
  const input = { shown: scene, own: { scene, step, sheet }, moment: 'after' } as const;
  const captured = foldStepCapturedPicture(input, render, connected);
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('a picture that is not kept as a scene');
  return captured.picture;
}

/** How a pattern is turned about its middle on the page it is drawn on. */
type Turned = (at: Pt) => Pt;
const AS_IT_LIES: Turned = (at) => at;
export const QUARTER_TURNED: Turned = ([x, y]) => [-y, x];

/** The crease pattern of a state of a square sheet, for a step to keep as its own. */
export function patternOfState(
  id: string,
  { scene }: FoldedState,
  turned = AS_IT_LIES
): DiagramCpDocumentAsset {
  const at = ({ x, y }: { x: number; y: number }): Pt => turned([x - 0.5, 0.5 - y]);
  const creases = scene.creases.flatMap(({ kind, letter, from, to }): Drawn[] =>
    kind === 'border' ? [] : [[kind === 'fold' && letter ? letter : 'aux', at(from), at(to)]]
  );
  const marks = (scene.crease_marks ?? []).map(({ from, to }): Drawn => ['aux', at(from), at(to)]);
  return patternAsset(id, [...creases, ...marks], PATTERN_PER_SHEET_UNIT);
}

/** A step drawn from the pattern of a state, which it keeps under its own id. */
export const stepOfState = (id: string, state: FoldedState, turned = AS_IT_LIES): DiagramStep => ({
  ...createStep(() => id),
  source: sheetSource(id, FLAT, PATTERN_PER_SHEET_UNIT),
  picture: onPattern(pictureOfState(state), turned),
});

/** A picture whose paper is told by the places it has on a pattern that is turned. */
function onPattern(picture: DiagramScenePicture, turned: Turned): DiagramScenePicture {
  const faces = JSON.parse(picture.paperFaces!) as { points: [number, number, number, number][] };
  const points = faces.points.map(([x, y, ...seen]) => [...turned([x, y]), ...seen]);
  return { ...picture, paperFaces: JSON.stringify({ ...faces, points }) };
}

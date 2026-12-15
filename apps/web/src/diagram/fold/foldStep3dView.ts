/**
 * What Pose's live 3D view of a Fold step draws (`DiagramPose3dView`), read
 * from the Fold session's replay as a capture reads it
 * (`readFoldStepCapture`): the state the step shows, as the spatial payload
 * Fold's engine answers for it — Edit's render model with Fold's order as its
 * stacks, and its crease marks — the model a linked pattern's live view draws
 * from Edit's kernel. And the state's default view from the front, which
 * Reset Pose returns to, so the toolbar can hold Reset while the step is
 * there already.
 *
 * Fold's code (`foldEntry.ts`): the Diagram reaches it through the gateway.
 * React-free and store-free: the session is injected.
 */
import type { TFunction } from 'i18next';
import { isPlacedFoldScene } from '../../fold/engine/foldEngineWire';
import type { FoldSession } from '../../fold/session/foldSession';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { DiagramPoseSpatialView } from '../capture/poseController';
import type { DiagramFoldStepSource } from '../document/diagramDocument';
import { foldStateDiagramCamera } from './foldStep3dCamera';
import { readFoldStepCapture } from './foldStepCapture';

export interface FoldStep3dView {
  view: DiagramPoseSpatialView;
  /** The state's default view from the front — the turn view for a 3D turn's state: where Reset Pose turns the step. */
  home: FoldedFigureCamera;
}

/** The live view of the 3D state a Fold step shows; null when it shows none, or the session cannot say. */
export async function readFoldStep3dView(
  session: FoldSession,
  source: Pick<DiagramFoldStepSource, 'sequence' | 'step' | 'through' | 'moment'>,
  t: TFunction
): Promise<FoldStep3dView | null> {
  const read = await readFoldStepCapture(session, source, t);
  if (read.status !== 'ready') return null;
  const shown = read.input.picture.shown;
  if (!isPlacedFoldScene(shown)) return null;
  return {
    view: { model: shown.spatial.render, aux: shown.spatial.aux_lines },
    // The turn view for a 3D turn's state (L28), as its card starts.
    home: foldStateDiagramCamera(shown, read.input.home),
  };
}

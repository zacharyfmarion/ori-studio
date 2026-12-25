/**
 * Where a step of the diagram is seen from in a video (`FoldVideoPose`): the
 * camera its own picture was drawn with, the plane that picture lies in, and
 * the outline it is seen through when it is zoomed.
 */
import type { FoldStateScene } from '../../fold/engine/foldEngineWire';
import type { FoldVideoPose } from '../../fold/video/foldVideo';
import type { DiagramDocument, DiagramStep } from '../document/diagramDocument';

/**
 * `shown` is the state of the Fold sequence its picture shows, when the video
 * has that state's paper; null where it has only the picture. The pose is null
 * for a step with no picture at all.
 */
export function diagramVideoPose(
  _step: DiagramStep,
  _assets: DiagramDocument['assets'],
  _shown: FoldStateScene | null
): FoldVideoPose | null {
  throw new Error('Not built yet.');
}

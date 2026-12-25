/**
 * A step as its card draws it, for a video to lay down in the plane of its pose
 * (`FoldVideoDrawing`): the paper in one picture, the marks in another.
 */
import type { FoldVideoDrawing, FoldVideoPose } from '../../fold/video/foldVideo';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { DiagramDocument, DiagramEntry } from '../document/diagramDocument';

export interface DiagramVideoDrawingRequest {
  /** A step, or a turn that has no paper on either side to turn: that is its symbol alone. */
  entry: DiagramEntry;
  assets: DiagramDocument['assets'];
  pose: FoldVideoPose;
  /** How much of the paper a picture of the video is across there (`FoldVideoStudio.spans`): the pens are as heavy in every step. */
  span: number;
  /** The video's, in place of the document's. */
  style: PaperStyle;
}

/** Null for a step with nothing to draw. */
export async function diagramVideoDrawing(
  _request: DiagramVideoDrawingRequest
): Promise<FoldVideoDrawing | null> {
  throw new Error('Not built yet.');
}

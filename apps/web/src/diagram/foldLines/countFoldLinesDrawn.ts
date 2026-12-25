import { trackDiagramFoldLinesDrawn, type DiagramFoldLinesDrawnVia } from '../../analytics';
import type { DiagramDocument } from '../document/diagramDocument';
import { foldLinesAdded } from './foldLineCounts';

/** Count the fold lines the app drew, `before` to `after`, if any, as drawn `via`. */
export function countFoldLinesDrawn(
  via: DiagramFoldLinesDrawnVia,
  before: DiagramDocument | null,
  after: DiagramDocument | null
): void {
  const lines = foldLinesAdded(before, after);
  if (lines > 0) trackDiagramFoldLinesDrawn(via, lines);
}

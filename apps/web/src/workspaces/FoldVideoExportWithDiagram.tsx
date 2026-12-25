import { FoldVideoExportModal } from '../components/fold/video/FoldVideoExportModal';
import { foldDiagramSentence, withoutLines } from '../diagram/fold/foldDiagramSentence';
import { foldVideoMarks } from '../diagram/fold/foldVideoMarks';
import type { FoldVideoDiagram } from '../fold/video/foldVideoServices';

const DIAGRAM: FoldVideoDiagram = {
  // Its lines have no names, in the words or on the paper.
  sentence: (t, step) => foldDiagramSentence(t, withoutLines(step)),
  drawingOf: foldVideoMarks,
};

/** Fold's "Export video…" window, with what the Diagram says of the same steps and draws on them. */
export function FoldVideoExportWithDiagram() {
  return <FoldVideoExportModal diagram={DIAGRAM} />;
}

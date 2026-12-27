import { FoldExportModal } from '../components/fold/export/FoldExportModal';
import {
  FoldVideoExportPage,
  type FoldVideoSubject,
} from '../components/fold/video/FoldVideoExportPage';
import { DEFAULT_DIAGRAM_STYLE } from '../diagram/document/diagramDocument';
import { foldDiagramSentence, withoutLines } from '../diagram/fold/foldDiagramSentence';
import { foldVideoMarks } from '../diagram/fold/foldVideoMarks';
import { diagramVideoServices } from '../diagram/video/diagramVideoServices';
import { foldStoredPaperStyle } from '../fold/document/foldSequenceDocument';
import { foldVideoServices, type FoldVideoDiagram } from '../fold/video/foldVideoServices';
import { shownFoldSequence, shownFoldTitle } from '../store/workspaceStore/foldState';

/** What the Diagram says of a sequence's steps and draws on them. */
const DIAGRAM: FoldVideoDiagram = {
  // Its lines have no names, in the words or on the paper.
  sentence: (t, step) => foldDiagramSentence(t, withoutLines(step)),
  drawingOf: foldVideoMarks,
};

const SEQUENCE_VIDEO: FoldVideoSubject = {
  source: 'fold',
  title: shownFoldTitle,
  style: (state) => foldStoredPaperStyle(shownFoldSequence(state)?.document),
  services: (t) => foldVideoServices(t, DIAGRAM),
};

const DIAGRAM_VIDEO: FoldVideoSubject = {
  source: 'diagram',
  // As the Diagram's other exports name their files.
  title: (state) => state.diagram?.title.trim() || 'Diagram',
  style: (state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE,
  services: diagramVideoServices,
};

/** Fold's export window, its video with the Diagram's words and marks. */
export function FoldExportWithDiagram() {
  return <FoldExportModal video={SEQUENCE_VIDEO} />;
}

/** The Video tab of the Diagram's export window, which is Fold's own, over the diagram. */
export function DiagramVideoExportPage({ active, close }: { active: boolean; close: () => void }) {
  return <FoldVideoExportPage subject={DIAGRAM_VIDEO} active={active} close={close} />;
}

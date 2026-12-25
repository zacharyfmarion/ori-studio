import {
  FoldVideoExportModal,
  type FoldVideoSubject,
} from '../components/fold/video/FoldVideoExportModal';
import { DEFAULT_DIAGRAM_STYLE } from '../diagram/document/diagramDocument';
import { foldDiagramSentence, withoutLines } from '../diagram/fold/foldDiagramSentence';
import { foldVideoMarks } from '../diagram/fold/foldVideoMarks';
import { diagramVideoServices } from '../diagram/video/diagramVideoServices';
import { foldStoredPaperStyle } from '../fold/document/foldSequenceDocument';
import { foldVideoServices, type FoldVideoDiagram } from '../fold/video/foldVideoServices';
import type { FoldVideoSource } from '../fold/video/foldVideoSettings';
import type { FoldVideoRequest } from '../fold/video/foldVideoUiStore';
import { shownFoldSequence, shownFoldTitle } from '../store/workspaceStore/foldState';

/** What the Diagram says of a sequence's steps and draws on them. */
const DIAGRAM: FoldVideoDiagram = {
  // Its lines have no names, in the words or on the paper.
  sentence: (t, step) => foldDiagramSentence(t, withoutLines(step)),
  drawingOf: foldVideoMarks,
};

const SUBJECTS: Record<FoldVideoSource, FoldVideoSubject> = {
  fold: {
    loadId: (state) => state.foldLoadId,
    title: shownFoldTitle,
    style: (state) => foldStoredPaperStyle(shownFoldSequence(state)?.document),
    services: (t) => foldVideoServices(t, DIAGRAM),
  },
  diagram: {
    loadId: (state) => (state.diagram ? state.diagramLoadId : null),
    // As the Diagram's other exports name their files.
    title: (state) => state.diagram?.title.trim() || 'Diagram',
    style: (state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE,
    services: diagramVideoServices,
  },
};

/** The "Export video…" window, over Fold's sequence or the diagram. */
export function FoldVideoExportWithDiagram({ request }: { request: FoldVideoRequest }) {
  return <FoldVideoExportModal request={request} subject={SUBJECTS[request.source]} />;
}

import { FoldVideoExportModal } from '../components/fold/video/FoldVideoExportModal';
import { foldDiagramSentence } from '../diagram/fold/foldDiagramSentence';

/** Fold's "Export video…" window, its captions the words the Diagram gives the same steps. */
export function FoldVideoExportWithCaptions() {
  return <FoldVideoExportModal sentence={foldDiagramSentence} />;
}

import { FoldVideoExportModal } from '../components/fold/video/FoldVideoExportModal';
import { foldDiagramSentence, withoutLines } from '../diagram/fold/foldDiagramSentence';
import type { FoldVideoSentence } from '../fold/video/foldVideoServices';

/** The words the Diagram gives the same steps. The video draws no lines but the paper's own. */
const captionOf: FoldVideoSentence = (t, step) => foldDiagramSentence(t, withoutLines(step));

/** Fold's "Export video…" window, with its captions. */
export function FoldVideoExportWithCaptions() {
  return <FoldVideoExportModal sentence={captionOf} />;
}

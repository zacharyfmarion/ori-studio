import {
  trackDiagramWebPageExportFailed,
  type DiagramWebPageStage,
} from '../../analytics/trackDiagramWebPage';
import { reportError } from '../../monitoring';

/** Something in the Web page tab failed: the error to the crash reporter, the stage to the count. */
export function reportWebPageFailure(stage: DiagramWebPageStage, cause: unknown): void {
  trackDiagramWebPageExportFailed(stage);
  reportError(cause, { surface: 'diagram:web-page-export', tags: { stage } });
}

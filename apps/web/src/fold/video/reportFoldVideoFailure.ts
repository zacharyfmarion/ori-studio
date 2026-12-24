import { trackFoldVideoExportFailed, type FoldVideoStage } from '../../analytics/trackFoldVideo';
import { reportError } from '../../monitoring';

/** Something in the video's window failed: the error to the crash reporter, the stage to the count. */
export function reportFoldVideoFailure(stage: FoldVideoStage, cause: unknown): void {
  trackFoldVideoExportFailed(stage);
  reportError(cause, { surface: 'fold:video-export', tags: { stage } });
}

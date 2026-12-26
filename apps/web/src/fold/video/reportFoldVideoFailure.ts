import { trackFoldVideoExportFailed, type FoldVideoStage } from '../../analytics/trackFoldVideo';
import { reportError } from '../../monitoring';
import type { FoldVideoSource } from './foldVideoSettings';

/** Something in the video's window failed: the error to the crash reporter, the stage to the count. */
export function reportFoldVideoFailure(
  source: FoldVideoSource,
  stage: FoldVideoStage,
  cause: unknown
): void {
  trackFoldVideoExportFailed(source, stage);
  reportError(cause, { surface: `${source}:video-export`, tags: { stage } });
}

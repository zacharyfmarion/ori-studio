import { trackDiagramStepOpened, type DiagramStepOpenedVia } from '../analytics';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { DiagramDetailMode } from '../store/workspaceStore/types';
import { simulatedSaveNow } from './capture/openLinkedPose';

/** Open a step in detail, in Pose or Annotate, counting how it was opened. Whether it opened. */
export function openDiagramStep(
  stepId: string,
  via: DiagramStepOpenedVia,
  mode: DiagramDetailMode = 'pose'
): boolean {
  const opened = useWorkspaceStore.getState().openDiagramStep(stepId, mode);
  if (opened) trackDiagramStepOpened(via, mode);
  return opened;
}

/**
 * Pose Again, for a step only Pose can take a picture of (`needsPose`): the
 * model Pose shows of it is saved as it stands, else Pose opens on it, where
 * Done saves it.
 */
export function poseStepAgain(stepId: string): void {
  if (!simulatedSaveNow(stepId)) openDiagramStep(stepId, 'pose_again');
}

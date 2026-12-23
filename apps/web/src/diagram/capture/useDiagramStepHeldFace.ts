import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  buildDiagramStepHeldFaceRow,
  type DiagramStepHeldFaceRow,
} from '../actions/diagramStepHeldFaceActions';
import { isLockedStep, ownsPattern, type DiagramStep } from '../document/diagramDocument';
import { openLinkedPoseOf } from './openLinkedPose';
import { resetStepHeldFace } from './stepHeldFaceActions';
import { isOwnHeld } from './stepHold';
import { openDiagramStepLayerOrder } from './stepLayerOrderActions';

/**
 * A linked step's Held face row (`implementation-plans/hold-still-face.md`,
 * P6), bound to the store: Auto or Picked from its saved source
 * (`diagramStepHeldFaceActions.ts`), held as the Layer order row is. Pick
 * opens the step's Layer order dialog with the Hold still pin pressed — on
 * the step open in Pose, through Pose's controller, as the row's Edit… does;
 * Reset holds the same face as Edit again (`resetStepHeldFace`). Null for a
 * step with no such row.
 */
export function useDiagramStepHeldFace(step: DiagramStep | null): DiagramStepHeldFaceRow | null {
  const { t } = useTranslation();
  const source = step && !isLockedStep(step) && step.source?.kind === 'cp' ? step.source : null;
  const stepId = source ? step!.id : null;
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const busy = useWorkspaceStore(
    (state) => stepId !== null && Object.hasOwn(state.diagramCaptures, stepId)
  );
  const render = source?.render ?? null;
  const picked = isOwnHeld(source?.held);
  const ownPattern = ownsPattern(source);
  const seeThrough = render?.mode === 'folded-flat' && step?.picture?.kind === 'fixed';
  return useMemo(() => {
    if (!render || stepId === null) return null;
    const pick = () => {
      // One session per step, whichever surface asks: the fold Pose holds never outlives the face an Apply holds.
      const pose = openLinkedPoseOf(stepId);
      void (pose
        ? pose.editLayerOrder('edit', 'diagram_step', { armHold: true })
        : openDiagramStepLayerOrder(stepId, 'edit', { armHold: true }));
    };
    const reset = () => void resetStepHeldFace(stepId);
    const row = buildDiagramStepHeldFaceRow(
      { render, picked, ownPattern, readOnly, busy, seeThrough },
      { t, pick, reset }
    );
    // Picked in the Layer order dialog, which does not open on a step's own pattern.
    return row && ownPattern ? { ...row, actions: [] } : row;
  }, [render, picked, ownPattern, readOnly, busy, seeThrough, stepId, t]);
}

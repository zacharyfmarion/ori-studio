/**
 * The Held face row's Reset (`implementation-plans/hold-still-face.md`, P6,
 * P7): a step holding a face picked for it alone, in its Layer order dialog,
 * put back on its sheet's face — the face Edit holds — so it follows its
 * sheet again. Edit holds none for a step that owns its pattern: that one goes
 * back to the middle of its paper. Pick is the dialog's
 * (`stepLayerOrderActions.ts`).
 */
import { trackHeldFaceChanged } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { isLockedStep, ownsPattern, stepById } from '../document/diagramDocument';
import { knownCreasesOf } from './captureCreases';
import { layerOrderOf, patternOf, sayCaptureOutcome } from './stepCaptureActions';
import { isOwnHeld, rejoinSheetHold } from './stepHold';

const store = { get: useWorkspaceStore.getState };

/** The undo step a reset makes. */
export const RESET_HELD_FACE_LABEL = 'Hold the same face as Edit';

/** The same, of a step that owns its pattern. */
export const RESET_OWN_HELD_FACE_LABEL = 'Hold the middle of the paper';

/**
 * Put a step holding a face of its own back on its sheet's, as one capture
 * and one undo step: its flat fold from the face its sheet holds, its pose
 * started over (Rotation 0°, Front), as Edit's reset starts a figure's, its
 * spread and presentation kept, and its order kept through its record — the
 * pin's Apply always saved one — restored on the new face as a Refresh
 * restores it. Counted once it lands, with no side: a record's restore folds
 * nothing to compare. Whether it captured; nothing for a step that follows
 * its sheet already, or shows no flat fold.
 */
export async function resetStepHeldFace(stepId: string): Promise<boolean> {
  const state = store.get();
  const step = state.diagram ? stepById(state.diagram, stepId) : null;
  if (!step || isLockedStep(step) || step.source?.kind !== 'cp') return false;
  const source = step.source;
  if (!isOwnHeld(source.held) || source.render.mode !== 'folded-flat') return false;
  const outcome = await state.captureDiagramStep(stepId, {
    scope: source.scope,
    known: knownCreasesOf(source),
    ...patternOf(source),
    render: { ...source.render, side: 'front', rotationDeg: 0 },
    kind: 'diagram-capture',
    label: ownsPattern(source) ? RESET_OWN_HELD_FACE_LABEL : RESET_HELD_FACE_LABEL,
    hold: rejoinSheetHold(source),
    ...layerOrderOf(source),
  });
  sayCaptureOutcome(outcome);
  if (outcome.status === 'captured' && outcome.changed)
    trackHeldFaceChanged({ via: 'diagram_step_reset' });
  return outcome.status === 'captured';
}

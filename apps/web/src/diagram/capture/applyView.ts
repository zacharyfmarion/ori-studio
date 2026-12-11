/**
 * Copy view from's Apply (`implementation-plans/diagram-copy-step-view.md`):
 * a view carried from another step (`carriedStepView`), taken onto a step as
 * it stands when the Apply runs, through that step's own pose path — a linked
 * pattern's `apply-view` request (`linkedPose.ts`), a Fold step's capture
 * (`applyDiagramFoldStepView`).
 *
 * Pure: no React, no store.
 */
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import type { DiagramFoldCaptureOutcome } from '../../store/workspaceStore/diagramFoldCapture';
import {
  creasePatternSide,
  drawnInPerspective,
  type DiagramCpRender,
} from '../document/diagramDocument';

/** The undo step an Apply makes, named after its button. */
export const APPLY_VIEW_LABEL = 'Apply view';

/**
 * What an Apply came to: the step shows the view now, or its layer order
 * could not be drawn and its record is flagged anew, one undo step either way
 * (`applied`); it showed it already, so nothing was recorded (`same`); the
 * step cannot take the view as it is shown now, its creases folding another
 * way than when it was posed — a Refresh's to sort out (`refused`); or
 * nothing changed — the step shown another way since, or its capture
 * refused, stopped or failed, each said as a pose's is (`not-applied`).
 */
export type AppliedStepView = 'applied' | 'same' | 'refused' | 'not-applied';

/**
 * `render` with the view `view` shows, and nothing else of `view`: in 3D the
 * camera's yaw, pitch and orient, its zoom, side and spread `render`'s own;
 * flat, the side and the turn, its layer solution, spread and presentation
 * `render`'s own; a crease pattern's turn, side and Flip creases, which are
 * all its render holds. Taken from the step as it stands, so what changed
 * since the view was carried — a spread, a zoom — stays. Null when the two
 * are shown different ways, or `render` is drawn in Perspective
 * (`drawnInPerspective`), whose view is its camera's.
 */
export function withAppliedView(
  render: DiagramCpRender,
  view: DiagramCpRender
): DiagramCpRender | null {
  if (render.mode === 'folded-3d' && view.mode === 'folded-3d') {
    const { orient: _own, ...camera } = render.camera;
    const { yaw, pitch, orient } = view.camera;
    return { ...render, camera: { ...camera, yaw, pitch, ...(orient ? { orient } : {}) } };
  }
  if (render.mode === 'folded-flat' && view.mode === 'folded-flat') {
    if (drawnInPerspective(render)) return null;
    return { ...render, side: view.side, rotationDeg: view.rotationDeg };
  }
  if (render.mode === 'crease-pattern' && view.mode === 'crease-pattern') {
    return {
      mode: 'crease-pattern',
      rotationDeg: view.rotationDeg,
      ...(creasePatternSide(view) === 'back' ? { side: 'back' as const } : {}),
      ...(view.flipCreases ? { flipCreases: true as const } : {}),
    };
  }
  return null;
}

/** What a capture of an Apply came to, as the Apply says it (`AppliedStepView`); none ran, `not-applied`. */
export function appliedViewOf(
  outcome: DiagramCaptureOutcome | DiagramFoldCaptureOutcome | null
): AppliedStepView {
  switch (outcome?.status) {
    case 'captured':
      return outcome.changed ? 'applied' : 'same';
    // Kept back (D10): the step keeps its picture, its record flagged as the Apply's undo step,
    // said as a pose's is. Flagged so already, nothing was recorded.
    case 'needs-attention':
      return outcome.changed ? 'applied' : 'not-applied';
    case 'view-refused':
      return 'refused';
    default:
      return 'not-applied';
  }
}

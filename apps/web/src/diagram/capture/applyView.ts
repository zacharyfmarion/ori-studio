/**
 * Copy view from's Apply (`implementation-plans/diagram-copy-step-view.md`):
 * a view carried from another step (`carriedStepView`), with that step's
 * layer spread (`implementation-plans/diagram-copy-view-spread.md`) and, in
 * 3D or Simulated, its light (`appliedLightOf`), taken onto a step as it
 * stands when the Apply runs, through that step's own pose path — a linked
 * pattern's `apply-view` request (`linkedPose.ts`), Pose's live simulator
 * where that shows it (`openSimulatorOf`), a Fold step's capture
 * (`applyDiagramFoldStepView`).
 *
 * Pure: no React, no store.
 */
import { sameSpread } from '../../cp-workspace/folded/layerSpreadSettings';
import { sameJson } from '../../lib/documentFile/values';
import { paperStyleValueEquals, type PaperLight } from '../../lib/paper/paperStyle';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import type { DiagramFoldCaptureOutcome } from '../../store/workspaceStore/diagramFoldCapture';
import {
  creasePatternSide,
  drawnInPerspective,
  type DiagramCpRender,
} from '../document/diagramDocument';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { DiagramLinkStatus } from './linkStatus';
import { redrawnOutsidePose } from './simulatedShape';

/** The undo step an Apply makes, named after its button. */
export const APPLY_VIEW_LABEL = 'Apply view';

/**
 * What an Apply came to: the step shows the view now, or its layer order
 * could not be drawn and its record is flagged anew, one undo step either way
 * (`applied`); it showed it already, so nothing was recorded (`same`); the
 * step cannot take the view as it is shown now, its creases folding another
 * way than when it was posed — a Refresh's to sort out (`refused`) — or its
 * model one only Pose's simulator has (`needs-pose`); or nothing changed —
 * the step shown another way since, or its capture refused, stopped or
 * failed, each said as a pose's is (`not-applied`).
 */
export type AppliedStepView = 'applied' | 'same' | 'refused' | 'needs-pose' | 'not-applied';

/**
 * Why a step shown `render` cannot take a view while its link stands at
 * `link`; null when it can. Its pattern or Fold step is gone, and it cannot be
 * posed at all (`unread`); or that changed since, and a folded step's picture
 * is not of what Apply would pose (`needs-refresh`). A link that cannot be
 * told yet (`unknown`) holds nothing: the press finds out.
 *
 * A step shown as Simulated also has to have a model to draw from the new
 * camera (`redrawnOutsidePose`): folded part way with none, only Pose, which
 * folds it again, can take its picture (`needs-pose`). While Pose's simulator
 * shows it (`simulating`), nothing holds it: what Apply saves is the model on
 * screen, of the pattern as it is now, as leaving Pose would.
 */
export function viewHeldBy(
  render: DiagramCpRender,
  link: DiagramLinkStatus | null,
  simulating = false
): 'needs-refresh' | 'needs-pose' | 'unread' | null {
  if (link === 'missing') return 'unread';
  const stale = link === 'stale';
  switch (render.mode) {
    case 'folded-flat':
    case 'folded-3d':
      return stale ? 'needs-refresh' : null;
    case 'simulated':
      if (simulating || (!stale && redrawnOutsidePose(render))) return null;
      return render.foldPercent > 0 ? 'needs-pose' : 'needs-refresh';
    default:
      return null;
  }
}

/**
 * `render` with the layer spread `from` shows: in 3D its spatial spread, or
 * none; flat its spread, or none, with every value it has — Default's
 * version, amount and reveal, Depth's amount and direction, Affine's amount,
 * layer held still, skew and axis. Copied as they are, not carried by the
 * paper: every pose verb keeps a spread as it is, a direction or a reveal on
 * the screen and an axis on the sheet, so on a step given `from`'s view they
 * spread its layers as `from` shows them. A flat fold keeps its own
 * presentation, but is not drawn in Perspective where `from` is not
 * (`drawnInPerspective`): a Perspective presentation left on it, under
 * another spread or none, which a Default spread given to it would draw, goes
 * back to Diagram, its kept camera its own. A crease pattern, or a render
 * shown another way than `from`, as it is.
 */
export function withSpreadOf(render: DiagramCpRender, from: DiagramCpRender): DiagramCpRender {
  if (render.mode === 'folded-3d' && from.mode === 'folded-3d') {
    const { spread: _own, ...unspread } = render;
    return from.spread ? { ...unspread, spread: from.spread } : unspread;
  }
  if (render.mode === 'folded-flat' && from.mode === 'folded-flat') {
    const { spread: _own, ...unspread } = render;
    const spread = from.spread ? { ...unspread, spread: from.spread } : unspread;
    return spread.presentation && drawnInPerspective(spread) && !drawnInPerspective(from)
      ? { ...spread, presentation: { ...spread.presentation, kind: 'diagram' } }
      : spread;
  }
  return render;
}

/**
 * The light an Apply gives a step shown `render` from a step lit `from` —
 * its own light, Custom or Off, or null for the diagram's
 * (`implementation-plans/diagram-step-light.md`, D9): in 3D or Simulated that
 * light, which is fixed to the view as the camera is, so a step given
 * another's camera looks lit the same way only in that step's light too.
 * Undefined for a view not drawn lit, which leaves the step's light as it is.
 */
export function appliedLightOf(
  render: DiagramCpRender,
  from: PaperLight | null
): PaperLight | null | undefined {
  return render.mode === 'folded-3d' || render.mode === 'simulated' ? from : undefined;
}

/** Whether a step lit `own` (null: the diagram's) is lit `light` already; any light is, for undefined. */
export function lightAlike(own: PaperLight | null, light: PaperLight | null | undefined): boolean {
  if (light === undefined) return true;
  if (light === null || own === null) return light === own;
  return paperStyleValueEquals(own, light);
}

/** Whether two renders' layers are spread alike: one spread, or none on either. A crease pattern has none. */
export function spreadAlike(a: DiagramCpRender, b: DiagramCpRender): boolean {
  const one = spreadOf(a);
  const other = spreadOf(b);
  if (one?.kind === 'spatial' || other?.kind === 'spatial')
    return sameJson(one ?? null, other ?? null);
  return sameSpread(one, other);
}

function spreadOf(render: DiagramCpRender) {
  return render.mode === 'folded-flat' || render.mode === 'folded-3d' ? render.spread : undefined;
}

/** `camera` turned to look the way `view` does, its zoom its own. */
export function turnedAs(camera: FoldedFigureCamera, view: FoldedFigureCamera): FoldedFigureCamera {
  const { orient: _own, ...rest } = camera;
  const { yaw, pitch, orient } = view;
  return { ...rest, yaw, pitch, ...(orient ? { orient } : {}) };
}

/**
 * `render` with the view `view` shows, and its layer spread (`withSpreadOf`),
 * and nothing else of `view`: in 3D the camera's yaw, pitch and orient, its
 * zoom and side `render`'s own; flat, the side and the turn, its layer
 * solution and presentation `render`'s own; a crease pattern's turn, side and
 * Flip creases, which are all its render holds; Simulated, the camera's yaw,
 * pitch and orient, its zoom, fold % and positions `render`'s own. Taken from
 * the step as it stands, so what changed since the view was carried — a zoom,
 * a layer order — stays. Null when the two are shown different ways, or
 * `render` is drawn in Perspective (`drawnInPerspective`), whose view is its
 * camera's.
 */
export function withAppliedView(
  render: DiagramCpRender,
  view: DiagramCpRender
): DiagramCpRender | null {
  if (render.mode === 'folded-3d' && view.mode === 'folded-3d') {
    return withSpreadOf({ ...render, camera: turnedAs(render.camera, view.camera) }, view);
  }
  if (render.mode === 'simulated' && view.mode === 'simulated') {
    return { ...render, view: turnedAs(render.view, view.view) };
  }
  if (render.mode === 'folded-flat' && view.mode === 'folded-flat') {
    if (drawnInPerspective(render)) return null;
    return withSpreadOf({ ...render, side: view.side, rotationDeg: view.rotationDeg }, view);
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
      return outcome.needsPose ? 'needs-pose' : 'refused';
    default:
      return 'not-applied';
  }
}

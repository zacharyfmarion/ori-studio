import { cpModelToSvg } from '../../lib/creasePatternViewport';
import { creasePatternRotationFromOrieditaMetadata } from '../../lib/orieditaNativeMetadata';
import type { WorkspaceState } from '../../store/workspaceStore/types';
import { uprightRotationForView } from '../annotations/annotationTransform';
import { cpOverlayViewStore, type CpOverlayViews } from '../cpOverlayViewStore';
import { modelViewFromCamera, userCameraToView } from '../renderer/camera';
import { canvasShowsEdit } from './canvasShowsEdit';

/** The turn does not depend on it. */
const ANY_VIEWPORT = { width: 1, height: 1, dpr: 1 };

/**
 * The rotation at which a newly created canvas object is upright on screen, in
 * the given space. Read from the imperative overlay-view store because placement
 * runs outside React — the same reason the canvas publishes it there in the
 * first place. With Edit's canvas gone, as when a fold lands after its workspace
 * was left, it is upright as the document will next be shown.
 */
export function uprightFrameAngle(
  space: keyof CpOverlayViews,
  state: Pick<WorkspaceState, 'activeEditingContext' | 'oristudioCpCamera' | 'oristudioCpDocument'>
): number {
  const { oristudioCpCamera, oristudioCpDocument } = state;
  const live = canvasShowsEdit(state) ? cpOverlayViewStore.get()?.[space] : null;
  if (live) return uprightRotationForView(live);
  // None is recorded for a file that is fitted just as the one before it was.
  const rotation = oristudioCpCamera
    ? oristudioCpCamera.rotation
    : (creasePatternRotationFromOrieditaMetadata(oristudioCpDocument?.document.metadata) ?? 0);
  const camera = { centerX: 0, centerY: 0, zoom: 1, rotation };
  return uprightRotationForView(
    space === 'user'
      ? userCameraToView(camera, ANY_VIEWPORT)
      : modelViewFromCamera(camera, ANY_VIEWPORT, cpModelToSvg)
  );
}

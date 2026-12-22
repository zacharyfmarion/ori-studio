import { cpModelToSvg } from '../../lib/creasePatternViewport';
import { uprightRotationForView } from '../annotations/annotationTransform';
import { cpOverlayViewStore, type CpOverlayViews } from '../cpOverlayViewStore';
import { modelViewFromCamera, userCameraToView, type UserCamera } from '../renderer/camera';

/** The turn does not depend on it. */
const ANY_VIEWPORT = { width: 1, height: 1, dpr: 1 };

/**
 * The rotation at which a newly created canvas object is upright on screen, in
 * the given space. Read from the imperative overlay-view store because placement
 * runs outside React — the same reason the canvas publishes it there in the
 * first place. With no canvas up, as when a fold lands after its workspace was
 * left, it is upright in `camera`, where the document was last looked at.
 */
export function uprightFrameAngle(space: keyof CpOverlayViews, camera: UserCamera | null): number {
  const live = cpOverlayViewStore.get()?.[space];
  if (live) return uprightRotationForView(live);
  if (!camera) return 0;
  return uprightRotationForView(
    space === 'user'
      ? userCameraToView(camera, ANY_VIEWPORT)
      : modelViewFromCamera(camera, ANY_VIEWPORT, cpModelToSvg)
  );
}

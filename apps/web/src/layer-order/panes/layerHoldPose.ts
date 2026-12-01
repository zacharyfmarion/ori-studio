/**
 * The Hold still pin's poses (`implementation-plans/hold-still-face.md`,
 * D2–D5, build decision 3): for every face, how the folded pane shows the
 * figure held still by it, read off the two scenes the session draws as it
 * opens.
 *
 * Holding another face never changes the order on screen inside the dialog
 * (D6): a fold from face F is the session's fold moved rigidly, so its
 * picture is the session's own, seen from the side F shows its front from
 * and turned so F lies as the crease pattern draws it. Each face's map from
 * the crease pattern to a scene says both (`lib/layerOrder/heldFace.ts`): it
 * is proper from the side the face shows its front from, mirrored from the
 * other, and its angle against the starting face's is the turn that undoes
 * it.
 *
 * Pure: scenes in, poses out.
 */
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { faceSheetTurn } from '../../lib/layerOrder/heldFace';
import { insideEvenOdd } from '../../cp-workspace/picking/polygonContains';
import type { LayerFace } from '../engine/faceIndex';
import type { LayerHoldPose, LayerHoldPoses } from '../model/layerOrderEngineFacts';
import { paneFacesOf, ringInterior } from './layerPaneFigure';

/** The session's scenes of the order on screen, per side (`LayerOrderScenes`). */
export interface LayerHoldScenes {
  readonly front: OristudioCpFoldedPaperScene | null;
  readonly back: OristudioCpFoldedPaperScene | null;
}

/** An angle in degrees, in [0, 360); a hair under a whole turn, from float drift, is none. */
function wrapDegrees(degrees: number): number {
  const wrapped = ((degrees % 360) + 360) % 360;
  return wrapped > 360 - 1e-9 ? 0 : wrapped + 0;
}

/**
 * Every face's pose held still, by face, for the session's fold, which holds
 * `startingFace` (the request's `startingFaceId` less one). A face the scenes
 * name no ring for has none, so the pin can't take it. Null with no front
 * scene, or when the starting face itself does not read as front up on it,
 * which no fold draws: the pin is then not offered rather than guessed at.
 *
 * The turn is measured against the starting face's own angle, so a fold
 * whose model turns the paper (`model.rotation`) poses as its fold from the
 * picked face would draw it.
 */
export function layerHoldPoses(scenes: LayerHoldScenes, startingFace: LayerFace): LayerHoldPoses | null {
  const { front, back } = scenes;
  if (!front) return null;
  const base = faceSheetTurn(front, startingFace);
  if (!base || base.mirrored) return null;
  const rings = paneFacesOf(front).pattern;
  return front.faces.map((_, face): LayerHoldPose | null => {
    const ring = rings[face];
    const spot = ring && ring.length >= 3 ? ringInterior(ring) : null;
    if (!spot) return null;
    const fromFront = faceSheetTurn(front, face);
    if (!fromFront) return null;
    if (!fromFront.mirrored) {
      return { side: 'front', paneTurnDeg: wrapDegrees(base.turnDeg - fromFront.turnDeg), spot };
    }
    // Mirrored from the front: the face shows its front from the back.
    const fromBack = back ? faceSheetTurn(back, face) : null;
    if (!fromBack || fromBack.mirrored) return null;
    return { side: 'back', paneTurnDeg: wrapDegrees(base.turnDeg - fromBack.turnDeg), spot };
  });
}

/**
 * Where the crease pattern pane dots the held face (D4): at its spot when
 * that lies inside the face's ring, else inside the face. A spot a host saved
 * may lie on a crease or a vertex (the middle of the paper, say), and still
 * the dot marks the face the fold holds. Null for a face with no ring.
 */
export function heldDotAt(ring: readonly Point[] | undefined, spot: Point | null): Point | null {
  if (!ring || ring.length < 3) return null;
  if (spot && insideEvenOdd(ring, spot)) return { x: spot.x, y: spot.y };
  return ringInterior(ring);
}

/**
 * Where a Diagram step pictures a 3D Fold state from
 * (`implementation-plans/fold-3d-folds.md`, "Downstream", D8): the views Fold
 * names for a state, as the camera a step's `folded-3d` render stores
 * (`FoldedFigureCamera`), so the Diagram's 3D capture (`capture3dPicture`) and
 * Pose (`DiagramPose3dView`) take a Fold step's 3D state as they take a linked
 * pattern's.
 *
 * - **Default:** the state's default view (`foldStateDefaultView`), the one
 *   its card in Fold's strip is drawn at, so a pulled step shows what its
 *   card showed.
 * - **Top:** the step's own view, straight at the held face (Fold's front
 *   view, `FOLD_FRONT_VIEW`), from the front or, seen from the back, from
 *   behind. It keeps the name it had when the held face lay on a table and
 *   this looked down on it: the picture is the same absolute camera.
 *
 * A stored camera has yaw, pitch, zoom and an orientation; Fold's views also
 * roll, which goes into the orientation (`withRollAbsorbed`), the picture
 * unchanged. Its zoom is 1: the frame is the model's bounding sphere, as the
 * card's is.
 *
 * Pure: no React, no store, no engine.
 */
import type { FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import {
  FOLD_FRONT_VIEW,
  foldHomeOrient,
  foldHomeRotation,
  foldKernelFrame,
  foldOrbitView,
} from '../../fold/canvas/placed/foldPlacedCamera';
import { foldStateDefaultView } from '../../fold/canvas/placed/foldPlacedViews';
import { antipodalCamera, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { withRollAbsorbed } from '../../paper3d/orbit/simulatorOrbit';

/** A view of a 3D state Fold names: its default view, or straight at the held face (its front view). */
export type FoldStateView = 'default' | 'top';

/**
 * The camera a step shows a 3D state from at a named view, from the side
 * `side` says: the view itself from the front, the eye opposite it from the
 * back (`antipodalCamera`, as a linked pattern's other side is).
 */
export function foldStateDiagramCamera(
  scene: Pick<FoldPlacedScene, 'spatial' | 'creases' | 'view'>,
  view: FoldStateView = 'default',
  side: 'front' | 'back' = 'front'
): FoldedFigureCamera {
  const home = foldHomeRotation(scene.view);
  const angles = view === 'top' ? FOLD_FRONT_VIEW : foldStateDefaultView(scene, home);
  const orbit = withRollAbsorbed(
    foldOrbitView(angles, foldHomeOrient(home, foldKernelFrame(scene.spatial)))
  );
  const camera: FoldedFigureCamera = orbit.orient
    ? { yaw: orbit.yaw, pitch: orbit.pitch, zoom: 1, orient: orbit.orient }
    : { yaw: orbit.yaw, pitch: orbit.pitch, zoom: 1 };
  return side === 'back' ? antipodalCamera(camera) : camera;
}

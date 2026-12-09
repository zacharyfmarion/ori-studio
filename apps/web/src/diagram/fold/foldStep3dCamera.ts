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
 * - **Top:** the step's own view, looking down on the table (Fold's top
 *   view), from above or, seen from the back, from below. A card posed so
 *   reads its letters there (`foldStateSeenFromAbove`,
 *   `implementation-plans/fold-3d-hold-still.md`, L20).
 * - **Turn:** where a 3D turn's state starts, and Reset Pose returns: Fold's
 *   turn view, from the front and 50° up, since the turn chose how the model
 *   stands (`foldStateHomeView`, L28).
 *
 * A stored camera has yaw, pitch, zoom and an orientation; Fold's views also
 * roll, which goes into the orientation (`withRollAbsorbed`), the picture
 * unchanged. Its zoom is 1: the frame is the model's bounding sphere, as the
 * card's is.
 *
 * Pure: no React, no store, no engine.
 */
import {
  foldStepLandsAtTurnView,
  type FoldStepNode,
} from '../../fold/document/foldSequenceDocument';
import type { FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import {
  FOLD_TOP_VIEW,
  foldHomeOrient,
  foldHomeRotation,
  foldKernelFrame,
  foldOrbitView,
} from '../../fold/canvas/placed/foldPlacedCamera';
import { foldStateDefaultView } from '../../fold/canvas/placed/foldPlacedViews';
import {
  antipodalCamera,
  folded3dEyeDirection,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { withRollAbsorbed } from '../../paper3d/orbit/simulatorOrbit';

/** A view of a 3D state Fold names: its default view, straight down on the table, or a turned state's turn view. */
export type FoldStateView = 'default' | 'top' | 'turn';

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
  // The turn view is the one Fold's own default view gives a turned state, so it is asked of it.
  const angles =
    view === 'top' ? FOLD_TOP_VIEW : foldStateDefaultView(scene, home, view === 'turn');
  const orbit = withRollAbsorbed(
    foldOrbitView(angles, foldHomeOrient(home, foldKernelFrame(scene.spatial)))
  );
  const camera: FoldedFigureCamera = orbit.orient
    ? { yaw: orbit.yaw, pitch: orbit.pitch, zoom: 1, orient: orbit.orient }
    : { yaw: orbit.yaw, pitch: orbit.pitch, zoom: 1 };
  return side === 'back' ? antipodalCamera(camera) : camera;
}

/**
 * The view a state's card starts at, and that Reset Pose returns to, by the
 * step that landed the state: the turn view (`'turn'`) for a 3D turn's, since
 * the turn chose how the model stands (L28, `foldStepLandsAtTurnView`); every
 * other state's default view, read from the home after earlier turns.
 */
export function foldStateHomeView(landedBy: FoldStepNode | null | undefined): FoldStateView {
  return foldStepLandsAtTurnView(landedBy) ? 'turn' : 'default';
}

/** How far from the top view's eye a camera may look and still be from above: float noise, no more. */
const FROM_ABOVE = 1e-9;

/**
 * Whether `camera` looks at a 3D state from above on `side`: along the top
 * view's eye (from below, seen from the back), at any zoom and any roll about
 * that eye. A card drawn so reads its letters there (L20).
 */
export function foldStateSeenFromAbove(
  scene: Pick<FoldPlacedScene, 'spatial' | 'creases' | 'view'>,
  camera: FoldedFigureCamera,
  side: 'front' | 'back'
): boolean {
  const [a, b, c] = folded3dEyeDirection(camera);
  const [x, y, z] = folded3dEyeDirection(foldStateDiagramCamera(scene, 'top', side));
  return a * x + b * y + c * z > 1 - FROM_ABOVE;
}

import {
  applyMat3,
  foldHomeRotation,
  type FoldOrbitAngles,
  type Vec3,
} from '../canvas/placed/foldPlacedCamera';
import {
  foldEyeDirection,
  foldLandedDefaultView,
  foldRaisedHinge,
} from '../canvas/placed/foldPlacedViews';
import { isLockedStep, type FoldPaperSide } from '../document/foldSequenceDocument';
import { isPlacedFoldScene } from '../engine/foldEngineWire';
import { foldFacingSide } from '../sequence/foldSeenSides';
import type { FoldSession, FoldStateCall } from '../session/foldSession';
import { FOLD_SCENE_QUERY } from '../session/foldStateQueries';
import type { FoldCursorReady } from './foldSessionWaits';

const rootNormal: FoldStateCall<Vec3 | null> = async (engine, state) => {
  const poses = await engine.poses(state);
  const root = poses.faces.find((face) => face.id === poses.root);
  if (!root) return null;
  const [x, y, z] = root.pose.r;
  return [x[2], y[2], z[2]];
};

/** When an imported step lands on its raised anchor, keep the side of that face
 * the folder sees. Before the first orbit, use the same default as the pane
 * (`foldLandedDefaultView`): straight on after a 3D turn (L28). */
export async function foldImportViewedSide(
  session: FoldSession,
  where: FoldCursorReady,
  orbitOf?: (sequenceId: string) => FoldOrbitAngles | null
): Promise<FoldPaperSide | null> {
  const snapshot = session.store.getState();
  const node = where.cursor === null ? null : snapshot.nodes.get(where.cursor);
  if (!node?.summary || !snapshot.sequence) return null;
  // The whole view, a 3D turn's tilt included: the side seen is the turned model's.
  const home = foldHomeRotation(node.summary.view);
  let orbit = orbitOf?.(snapshot.sequence.id);
  if (!orbit) {
    const scene = await session.query(where.state, FOLD_SCENE_QUERY);
    if (scene.status !== 'answered' || !isPlacedFoldScene(scene.value)) return null;
    const { spatial } = scene.value;
    const step = snapshot.sequence.steps.find((entry) => entry.id === where.cursor);
    orbit = foldLandedDefaultView(step && !isLockedStep(step) ? step.op.kind : null, () =>
      foldRaisedHinge(spatial, home, node.spatial)
    );
  }
  const normal = await session.query(where.state, rootNormal);
  return normal.status === 'answered' && normal.value
    ? foldFacingSide(applyMat3(home, normal.value), foldEyeDirection(orbit))
    : null;
}

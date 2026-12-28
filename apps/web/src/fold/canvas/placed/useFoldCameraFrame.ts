import { useMemo, useState } from 'react';
import { useRenderLoopGuard } from '../../../hooks/useRenderLoopGuard';
import type { FoldStepNode } from '../../document/foldSequenceDocument';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import {
  foldFrameReach,
  foldMeshFrame,
  foldNextFrame,
  type FoldCameraFrame,
  type FoldHeldFrame,
} from './foldCameraFrame';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import { isFrameMotionIdentity } from './foldPlacedViews';
import { foldShownFrameMotion, foldShownKey, type FoldShownAt } from './foldShownFrames';

/** The frame held, with the scene it was decided for. */
interface Held extends FoldHeldFrame {
  scene: FoldPlacedScene;
}

/**
 * The 3D camera's frame for the state drawn (`foldNextFrame`): the mesh's
 * own when the pane turns 3D, then kept while each state shown is one fold
 * from the last, so the paper a fold left where it was holds its place on
 * screen. It is decided once a state's own scene is in (`placedShown`); a
 * flat state the pane keeps 3D, once its own picture is in, is the state the
 * next is one fold from. Null with no mesh, and let go when the pane is flat.
 */
export function useFoldCameraFrame(input: {
  /** The pane is 3D. */
  on: boolean;
  /** The 3D scene drawn: the shown state's, or the last one kept while the next is on its way. */
  scene: FoldPlacedScene | null;
  /** Its mesh. */
  built: FoldPlacedMesh | null;
  /** The shown state is 3D and `scene` is its own. */
  placedShown: boolean;
  /** The shown state is flat and its own picture is in. */
  flatShown: boolean;
  sequence: string;
  /** The untilted home camera's key (`FoldFrameNext.frameKey`): a 3D turn keeps the frame. */
  frameKey: string;
  shown: FoldShownAt;
  steps: readonly FoldStepNode[] | null;
  /** A landed step's re-base (`FoldSessionNode.rebase`). */
  rebaseOf: (id: string) => FoldRigidMotion | null | undefined;
}): FoldCameraFrame | null {
  const { on, scene, built, placedShown, flatShown, sequence, frameKey, shown, steps, rebaseOf } =
    input;
  const parents = useMemo(
    () => new Map((steps ?? []).map((step) => [step.id, step.parent])),
    [steps]
  );
  const own = useMemo(() => (built ? foldMeshFrame(built) : null), [built]);
  const guard = useRenderLoopGuard('useFoldCameraFrame');
  const [held, setHeld] = useState<Held | null>(null);
  if (!on) {
    if (held) setHeld(guard(null));
    return null;
  }
  if (!scene || !built || !own) return held?.frame ?? null;
  const settled =
    held !== null &&
    held.scene === scene &&
    held.sequence === sequence &&
    held.frameKey === frameKey;
  if (settled) {
    // The scene drawn is the one decided for: a state shown with it — the step an answer was committed
    // as, a flat state the pane keeps 3D — is the one the next state is one fold from. Unless a re-base
    // lies between them (D5): the frame's centre is a point of the frame it was taken in, so it goes.
    if ((placedShown || flatShown) && foldShownKey(held.shown) !== foldShownKey(shown)) {
      setHeld(
        guard(
          isFrameMotionIdentity(foldShownFrameMotion(steps ?? [], rebaseOf, held.shown, shown))
            ? { ...held, shown }
            : null
        )
      );
    }
    return held.frame;
  }
  // A scene kept while the next state's is on its way is no state's own: nothing is decided on it.
  if (!placedShown) return held?.frame ?? own;
  const frame = foldNextFrame(held, {
    sequence,
    frameKey,
    shown,
    own,
    reach: (centre) => foldFrameReach(scene.spatial.render, centre),
    parentOf: (id) => (parents.has(id) ? parents.get(id) : undefined),
    motion: (from) => foldShownFrameMotion(steps ?? [], rebaseOf, from, shown),
  });
  setHeld(guard({ frame, sequence, frameKey, shown, scene }));
  return frame;
}

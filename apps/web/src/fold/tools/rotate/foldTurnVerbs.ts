/**
 * What the 3D Rotate tool does that only the folded pane can do
 * (`implementation-plans/fold-3d-hold-still.md`, sections 5 and 6): Set
 * upright, which reads the eye and moves it in the same frame; Cancel, which
 * puts a ring in hand back or puts the eye back; and Apply, which records the
 * turn pending on the picture the pane shows. The pane registers them while
 * Rotate is in hand on a 3D state, the rings up or not; Set upright refuses
 * until they are. The window's buttons, the canvas's Escape and Enter
 * (`useFoldCanvasVerbs`) and the `fold.setUpright` key reach them here, as
 * the view keys reach `foldViewVerbs`, so none of them depends on where focus
 * is.
 */
import type { FoldRotate3dOp } from '../../document/foldSequenceDocument';
import type { FoldStepAdded } from '../../insert/foldAddStep';

export interface FoldTurnVerbs {
  /** Take the direction pointing up on screen as the model's up (section 6). Whether it did: not before the rings are up. */
  setUpright: () => boolean;
  /**
   * Esc or Cancel (L7): the ring in hand back where its drag began; else the
   * pending turn dropped, and the eye back where it was before a Set upright
   * press. Whether there was anything to cancel.
   */
  cancel: () => boolean;
  /**
   * Enter or Apply: the pending turn added as one step through `add` — at
   * the path's tip, or in before the next step (`addFoldStep`) — and Rotate
   * put down through `putDown` once it is (L30). Whether one was asked for.
   */
  apply: (add: (op: FoldRotate3dOp) => Promise<FoldStepAdded>, putDown: () => void) => boolean;
}

let registered: FoldTurnVerbs | null = null;

/** Register the 3D Rotate tool's verbs; the returned function takes them back. */
export function registerFoldTurnVerbs(verbs: FoldTurnVerbs): () => void {
  registered = verbs;
  return () => {
    if (registered === verbs) registered = null;
  };
}

/** The 3D Rotate tool's verbs, while Rotate is in hand on a 3D state; null otherwise. */
export function foldTurnVerbs(): FoldTurnVerbs | null {
  return registered;
}

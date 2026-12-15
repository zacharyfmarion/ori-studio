/**
 * Turn Model on the step open in Pose's 3D view, passed on to the Step pane,
 * whose three fields show and set it (`implementation-plans/pose-floor-rotation.md`,
 * section 6, L8): the turn the view shows from the count's zero (L13), and the
 * setter that turns the model there. The view publishes it while Turn Model is
 * on (`usePoseTurn`), so the pane needs no live view of its own, as it reads
 * the open step's linked Pose (`openLinkedPose.ts`, whose shape this is).
 *
 * The turn is null while the view is not up — loading, or its stored picture
 * shown instead — so the fields are there but held, and never pop in as it
 * loads (L8).
 */
import { useSyncExternalStore } from 'react';
import type { Turn3d, TurnRing } from '../../paper3d/turn/turnGimbal';

/** Turn Model on the open step's 3D view, as the Step pane's fields read and set it. */
export interface OpenPoseTurn {
  /** The turn shown, degrees per ring from the count's zero (L13); null until the live view is up. */
  turn: Turn3d | null;
  /** One ring set from its field: the view turns the model, and the camera is captured as an orbit's is. */
  setRing: (ring: TurnRing, degrees: number) => void;
}

let open: { stepId: string; turn: OpenPoseTurn } | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Turn Model on `stepId`'s 3D view, or nothing when it is off or no view shows it. */
export function publishOpenPoseTurn(stepId: string | null, turn: OpenPoseTurn | null): void {
  const next = stepId !== null && turn !== null ? { stepId, turn } : null;
  if (next?.stepId === open?.stepId && next?.turn === open?.turn) return;
  open = next;
  for (const listener of listeners) listener();
}

/** `turn` taken back by the view that published it: nothing, unless another has published since. */
export function withdrawOpenPoseTurn(turn: OpenPoseTurn): void {
  if (open?.turn === turn) publishOpenPoseTurn(null, null);
}

/** Turn Model on `stepId`'s 3D view, while it is on there; null otherwise. */
export function useOpenPoseTurn(stepId: string | null): OpenPoseTurn | null {
  const current = useSyncExternalStore(subscribe, () => open);
  return current !== null && current.stepId === stepId ? current.turn : null;
}

/** The same, outside React. */
export function openPoseTurnOf(stepId: string): OpenPoseTurn | null {
  return open !== null && open.stepId === stepId ? open.turn : null;
}

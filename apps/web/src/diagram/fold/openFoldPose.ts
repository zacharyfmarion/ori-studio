/**
 * The open step's Fold step Pose, passed on to the Step pane beside the step
 * detail (D13), as a linked step's is (`openLinkedPose.ts`). The detail's hook
 * is the live one: its view — a 3D state's, or a flat fold seen in
 * perspective — registers with it, so its Set Upright turns that view and its
 * Reset Pose knows the state's default view. A second hook in the pane, not
 * live, would know neither; the pane takes this one while the step is open.
 */
import { useSyncExternalStore } from 'react';
import type { DiagramFoldStepPose } from './useDiagramFoldStepPose';

let open: { stepId: string; pose: DiagramFoldStepPose } | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(next: { stepId: string; pose: DiagramFoldStepPose } | null): void {
  open = next;
  for (const listener of listeners) listener();
}

/** The live Pose of the Fold step open in detail. */
export function publishOpenFoldPose(stepId: string, pose: DiagramFoldStepPose): void {
  if (open?.stepId === stepId && open.pose === pose) return;
  set({ stepId, pose });
}

/** Let `pose` go, unless another has been published since. */
export function releaseOpenFoldPose(pose: DiagramFoldStepPose): void {
  if (open?.pose === pose) set(null);
}

/** The live Pose of `stepId`, while it is the Fold step open in detail; null otherwise. */
export function useOpenFoldPose(stepId: string | null): DiagramFoldStepPose | null {
  const current = useSyncExternalStore(subscribe, () => open);
  return current !== null && current.stepId === stepId ? current.pose : null;
}

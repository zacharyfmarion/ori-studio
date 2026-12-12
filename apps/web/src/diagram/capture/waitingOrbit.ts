/**
 * A live 3D view's orbit waiting to be captured, by step, as far as a verb
 * pressed beside the view needs it: dropped, as the view's own verbs drop
 * it, so what the verb gives the step is not then replaced by the orbit it
 * was pressed over. Copy view from's Apply is one (`useDiagramCopyView`).
 *
 * Registered by a Fold step's live 3D view while it is up
 * (`useFoldStep3dPose`). A linked pattern's view needs none: its pose
 * controller drops its own orbit as it runs any other verb.
 */
const waiting = new Map<string, Set<() => void>>();

/** `drop` lets go of `stepId`'s orbit waiting, and stops one being captured; until the returned function. */
export function registerWaitingOrbit(stepId: string, drop: () => void): () => void {
  const drops = waiting.get(stepId) ?? new Set<() => void>();
  waiting.set(stepId, drops);
  drops.add(drop);
  return () => {
    drops.delete(drop);
    if (drops.size === 0 && waiting.get(stepId) === drops) waiting.delete(stepId);
  };
}

/** Drop the orbit of `stepId` waiting to be captured, and stop one being captured; none, nothing. */
export function dropWaitingOrbit(stepId: string): void {
  for (const drop of waiting.get(stepId) ?? []) drop();
}

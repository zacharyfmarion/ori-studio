/**
 * The steps on either side of one, as what a step does is read from them: the
 * nearest with a picture, turns and steps with none yet passed over.
 *
 * Worked out once for a diagram's steps as they are.
 */
import {
  isLockedStep,
  isTurn,
  stepHasPicture,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from './diagramDocument';

type Neighbours = ReadonlyMap<string, DiagramStep>;

const known = new WeakMap<readonly DiagramEntry[], { before: Neighbours; after: Neighbours }>();

/** Each entry's nearest such step among those before it in `entries`. */
function passed(entries: readonly DiagramEntry[]): Neighbours {
  const nearest = new Map<string, DiagramStep>();
  let last: DiagramStep | null = null;
  for (const entry of entries) {
    if (isTurn(entry)) continue;
    if (last) nearest.set(entry.id, last);
    if (isLockedStep(entry) || stepHasPicture(entry)) last = entry;
  }
  return nearest;
}

function neighboursIn({ steps }: DiagramDocument) {
  let neighbours = known.get(steps);
  if (!neighbours) {
    neighbours = { before: passed(steps), after: passed([...steps].reverse()) };
    known.set(steps, neighbours);
  }
  return neighbours;
}

/** The step whose paper `stepId` starts from; null for the first. */
export function stepBefore(document: DiagramDocument, stepId: string): DiagramStep | null {
  return neighboursIn(document).before.get(stepId) ?? null;
}

/** The step whose creases say what `stepId` folds; null for the last. */
export function stepAfter(document: DiagramDocument, stepId: string): DiagramStep | null {
  return neighboursIn(document).after.get(stepId) ?? null;
}

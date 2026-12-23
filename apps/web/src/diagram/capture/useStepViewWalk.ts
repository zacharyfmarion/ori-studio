import { useEffect, useMemo, useState } from 'react';
import type { DiagramDocument } from '../document/diagramDocument';
import { passedStepViews, passedViewsKey, type PassedStepViews } from './passedStepViews';
import { startedWalk, type StepViewReads, type StepViewWalk } from './stepViewWalk';

/**
 * What a walk comes to while a row is shown (`passedStepViews.ts`): at once
 * where its first slice ends it, so a step opened or a run selected shows no
 * row that changes a moment later; else between frames, null until then.
 * Walked anew for another `begin` or `reads`; no walk for a null `begin`.
 */
export function useStepViewWalk<T>(
  begin: (() => StepViewWalk<T>) | null,
  reads: StepViewReads
): T | null {
  const started = useMemo(() => {
    const walk = begin && startedWalk(begin(), reads);
    return walk && { walk, atOnce: walk.end() };
  }, [begin, reads]);
  const [later, setLater] = useState<{ of: typeof started; value: T } | null>(null);
  useEffect(() => {
    if (!started || started.atOnce) return;
    const stop = new AbortController();
    void started.walk.goOn(stop.signal).then((end) => {
      if (end) setLater({ of: started, value: end.value });
    });
    return () => stop.abort();
  }, [started]);
  if (!started) return null;
  if (started.atOnce) return started.atOnce.value;
  return later?.of === started ? later.value : null;
}

/** A view being passed along the diagram, for a row. */
export interface Passing {
  /** The walk that works it out, begun anew each time it is asked for. */
  walk: () => StepViewWalk<PassedStepViews>;
  /** What it is worked out from (`passedViewsKey`). */
  key: string;
}

/**
 * The view of the step `sourceId` passed along `document` to the steps of
 * `asked`: the same object while what it is worked out from stays as it is
 * (`passedViewsKey`). Null with no step to pass it from.
 */
export function usePassing(
  document: DiagramDocument | null,
  sourceId: string | null,
  asked: ReadonlySet<string>
): Passing | null {
  const key = document && sourceId !== null ? passedViewsKey(document, sourceId, asked) : null;
  return useMemo(
    () =>
      document && sourceId !== null && key !== null
        ? { walk: () => passedStepViews(document, sourceId, asked), key }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- held by what it is worked out from
    [key]
  );
}

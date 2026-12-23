import { useEffect, useMemo, useState } from 'react';
import type { DiagramDocument, DiagramStep } from '../document/diagramDocument';
import {
  passedStepViews,
  passedViewsKey,
  type PassedStepViews,
  type StepViewWalk,
} from './passedStepViews';
import type { StepViewNow } from './stepViewModels';

/** How long a walk goes on before it gives the thread back: half a frame, so the pane scrolls and answers under it. */
const SLICE_MS = 8;

/** How a walk's steps are read while a row is only shown. */
export interface StepViewReads {
  /** A step's end as far as it can be had at once (`stepViewNow`). */
  now: (step: DiagramStep) => StepViewNow;
  /** A Fold step's in 3D, its state replayed (`readStepView`): it never rejects. */
  replay: (step: DiagramStep) => Promise<StepViewNow>;
}

/** A walk taken as far as its first slice goes, to be gone on with. */
export interface StartedWalk<T> {
  /** What it came to; null while it is not over. */
  end: () => { value: T } | null;
  /** Go on a slice at a time, replaying what it meets, to its end; null once `signal` stops it, where it can be taken up again. */
  goOn: (signal: AbortSignal) => Promise<{ value: T } | null>;
}

/** A walk started: its first slice walked at once, up to a Fold state to replay. */
export function startedWalk<T>(walk: StepViewWalk<T>, reads: StepViewReads): StartedWalk<T> {
  let at = walk.next();
  /** A slice of it; whether it met a Fold state to replay. */
  const slice = (): boolean => {
    const until = performance.now() + SLICE_MS;
    while (!at.done && performance.now() < until) {
      const now = reads.now(at.value);
      if (now.status === 'replay') return true;
      at = walk.next(now);
    }
    return false;
  };
  let toReplay = slice();
  const end = () => (at.done ? { value: at.value } : null);
  return {
    end,
    goOn: async (signal) => {
      while (!at.done) {
        const replayed = toReplay ? await reads.replay(at.value) : await nextTask();
        if (signal.aborted) return null;
        if (replayed) at = walk.next(replayed);
        toReplay = slice();
      }
      return end();
    },
  };
}

/** Let the page breathe between slices. */
function nextTask(): Promise<null> {
  return new Promise((resolve) => setTimeout(() => resolve(null), 0));
}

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

/** A view being passed along the diagram, for a row: the walk that works it out, begun anew each time it is asked for. */
export interface Passing {
  walk: () => StepViewWalk<PassedStepViews>;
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
      document && sourceId !== null
        ? { walk: () => passedStepViews(document, sourceId, asked) }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- held by what it is worked out from
    [key]
  );
}

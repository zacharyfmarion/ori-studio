/**
 * Work that reads one step's end after another (`passedStepViews.ts`,
 * `batchCopyViewStart.ts`), and the ways of walking it: at once, each end read
 * whatever it takes, or a few milliseconds at a time. The work asks for a
 * step's end as it comes to it, so how the ends are read is up to what walks
 * it.
 *
 * No React, no store.
 */
import type { DiagramStep } from '../document/diagramDocument';
import type { StepViewNow } from './stepViewModels';

/** Work that asks for one step's end after another, is given each as far as it can be had, and comes to a `T`. */
export type StepViewWalk<T> = Generator<DiagramStep, T, StepViewNow>;

/** What a walk comes to, walked at once: each end as `read` has it now. */
export function walkedAtOnce<T>(
  walk: StepViewWalk<T>,
  read: (step: DiagramStep) => StepViewNow
): T {
  let at = walk.next();
  while (!at.done) at = walk.next(read(at.value));
  return at.value;
}

/** What a walk comes to for a press: each end read whatever it takes, one after another. */
export async function walkedByReading<T>(
  walk: StepViewWalk<T>,
  read: (step: DiagramStep) => Promise<StepViewNow>
): Promise<T> {
  let at = walk.next();
  while (!at.done) at = walk.next(await read(at.value));
  return at.value;
}

/** How long a walk goes on before it gives the thread back: half a frame, so the page scrolls and answers under it. */
export const WALK_SLICE_MS = 8;

/** How a walk's steps are read a slice at a time. */
export interface StepViewReads {
  /** A step's end as far as it can be had at once (`stepViewNow`); `replay` for one to wait for. */
  now: (step: DiagramStep) => StepViewNow;
  /** The end of a step to wait for: a Fold state replayed, or a pattern folded (`readStepView`). It never rejects. */
  replay: (step: DiagramStep) => Promise<StepViewNow>;
}

/** A walk taken as far as its first slice goes, to be gone on with. */
export interface StartedWalk<T> {
  /** What it came to; null while it is not over. */
  end: () => { value: T } | null;
  /**
   * Go on a slice at a time, waiting for what has to be, to its end; null as
   * soon as `signal` stops it, whatever it is waiting for, where it can be
   * taken up again.
   */
  goOn: (signal: AbortSignal) => Promise<{ value: T } | null>;
}

/** A walk started: its first slice walked at once, up to an end to wait for. */
export function startedWalk<T>(walk: StepViewWalk<T>, reads: StepViewReads): StartedWalk<T> {
  let at = walk.next();
  /** A slice of it; whether it met an end to wait for. */
  const slice = (): boolean => {
    const until = performance.now() + WALK_SLICE_MS;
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
      const stopped = whenStopped(signal);
      while (!at.done) {
        const waitedFor = toReplay ? reads.replay(at.value) : nextTask();
        const replayed = await Promise.race([waitedFor, stopped]);
        if (signal.aborted) return null;
        if (replayed) at = walk.next(replayed);
        toReplay = slice();
      }
      return end();
    },
  };
}

/** Do `each` of `items` in turn, a slice at a time, as a walk goes; false once `signal` stops it. */
export async function inSlices<T>(
  items: readonly T[],
  signal: AbortSignal,
  each: (item: T) => void
): Promise<boolean> {
  let until = performance.now() + WALK_SLICE_MS;
  for (const item of items) {
    if (performance.now() >= until) {
      await nextTask();
      until = performance.now() + WALK_SLICE_MS;
    }
    if (signal.aborted) return false;
    each(item);
  }
  return !signal.aborted;
}

/** Resolves once `signal` is stopped. */
function whenStopped(signal: AbortSignal): Promise<null> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve(null);
    else signal.addEventListener('abort', () => resolve(null), { once: true });
  });
}

/** Let the page breathe between slices. */
export function nextTask(): Promise<null> {
  return new Promise((resolve) => setTimeout(() => resolve(null), 0));
}

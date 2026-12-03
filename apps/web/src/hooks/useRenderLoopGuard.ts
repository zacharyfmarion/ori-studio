import { useLayoutEffect, useRef } from 'react';

/**
 * How many times one place may set state while rendering, with no commit
 * between, before it is called a loop. A value that settles is set once or
 * twice; React itself gives up at 25 re-renders.
 */
export const RENDER_LOOP_LIMIT = 12;

/** State set while rendering that never settled, named by the place that set it. */
export class RenderLoopError extends Error {
  readonly label: string;

  constructor(label: string) {
    super(`Render loop: ${label} set state on every render and never settled`);
    this.name = 'RenderLoopError';
    this.label = label;
  }
}

/**
 * A guard for state set while rendering, as a hook keeps the last value it
 * was handed: `if (value !== kept) setKept(guard(value))`.
 *
 * That settles only if `value` keeps its identity from one render to the
 * next. Handed an array or object rebuilt on every render, the component
 * renders again at once, sets again, and so on until React gives up with
 * "Too many re-renders", an error that names neither the hook nor the value.
 * The guard counts the sets made with no commit and no task between them, and
 * past {@link RENDER_LOOP_LIMIT} throws a {@link RenderLoopError} naming
 * `label` instead.
 *
 * A hook that keeps a value only for its later renders needs no state at
 * all: `useKeptAtCommit` keeps it at commit, where nothing can loop.
 *
 * `label` reaches crash reports, which redact anything that could be the
 * user's (`lib/redact.ts`): plain words, with no dots, slashes, quotes or
 * digits. Name the hook, and the value when the hook keeps more than one.
 */
export function useRenderLoopGuard(label: string): <T>(value: T) => T {
  const sets = useRef(0);
  // A commit ends the count: whatever was set before it settled.
  useLayoutEffect(() => {
    sets.current = 0;
  });
  return <T,>(value: T): T => {
    // So does a task: a loop runs in one, a render interrupted and started again does not.
    if (sets.current === 0) {
      queueMicrotask(() => {
        sets.current = 0;
      });
    }
    sets.current += 1;
    if (sets.current > RENDER_LOOP_LIMIT) {
      sets.current = 0;
      throw new RenderLoopError(label);
    }
    return value;
  };
}

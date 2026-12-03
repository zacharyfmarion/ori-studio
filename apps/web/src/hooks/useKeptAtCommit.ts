import { useLayoutEffect, useRef } from 'react';

/**
 * A value a hook keeps from one render to the next, as the last commit left
 * it. `keep(last)` is handed what the last committed render kept (null before
 * one has) and returns what this render keeps: `last` itself to go on holding
 * it (the very object), a new value to replace it, or null to let it go. That
 * is also what this returns.
 *
 * For a hook that shows its last value while a new one is on its way, as the
 * Fold canvas holds its last picture while the next state loads. Such a hook
 * used to keep the value in state, set while rendering
 * (`if (value !== kept) setKept(value)`), which renders again at once and
 * never settles when handed a value rebuilt on every render: React's "Too
 * many re-renders" (#301), twice in production (`useRenderLoopGuard`). Here
 * nothing is set, so there is no loop to guard.
 *
 * It reads a ref while rendering, which is safe here because:
 *
 * - it is written only at commit (a layout effect), so a render that is
 *   thrown away (StrictMode, on in `src/main.tsx`, renders twice; React
 *   retries a render that threw) is never what the next render is handed;
 * - it is read only to choose what this render returns;
 * - it never triggers a render: a value new on every render costs that
 *   render's work, and nothing more.
 */
export function useKeptAtCommit<T>(keep: (last: T | null) => T | null): T | null {
  const committed = useRef<T | null>(null);
  // eslint-disable-next-line react-hooks/refs -- read only to choose this render's value; written only at commit, below
  const kept = keep(committed.current);
  useLayoutEffect(() => {
    committed.current = kept;
  }, [kept]);
  return kept;
}

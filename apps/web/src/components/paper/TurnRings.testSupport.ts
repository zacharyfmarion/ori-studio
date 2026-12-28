/**
 * What the rings' component tests share (`TurnRings.redraws.test.tsx`,
 * `TurnRings.pill.test.tsx`, and Fold's `FoldTurnRingsOver.test.tsx`): the
 * ring in focus as `useTurnRings` keeps it, and rings with no frame drawn.
 */
import type { TurnRingsBinding } from '../../paper3d/turn/turnRingsSource';
import type { TurnRingFocus, TurnRingFocusStore } from '../../paper3d/turn/useTurnRings';

/** The ring in focus, as `useTurnRings` keeps it: every change told, the pointer's place included. */
export function focusStore(): TurnRingFocusStore & { set: (next: TurnRingFocus | null) => void } {
  let focus: TurnRingFocus | null = null;
  const listeners = new Set<() => void>();
  const set = (next: TurnRingFocus | null) => {
    focus = next;
    for (const listener of listeners) listener();
  };
  return {
    focus: () => focus,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    leave: () => set(null),
    set,
  };
}

/** Rings with no frame drawn: their canvases stay clear, so only the pill is there to read. */
export const NOTHING_DRAWN: TurnRingsBinding = {
  drawn: () => null,
  subscribe: () => () => undefined,
  covered: () => false,
  take: () => 0,
  turn: () => undefined,
  release: () => undefined,
};

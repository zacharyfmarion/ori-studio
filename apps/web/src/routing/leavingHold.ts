/**
 * What stands in the way of the app's one route blocker (`useWelcomeDiscardGuard`)
 * besides the project: a window with work of its own. React Router runs only
 * the last blocker registered, so a window tells this one instead.
 */

/** `back`: the browser's Back, out of the window's own entry. `away`: the page changes. */
export type LeavingMove = 'back' | 'away';

export interface LeavingHold {
  /** Whether `move` has to wait for {@link release}. Asked as the browser moves: it answers at once. */
  holds(move: LeavingMove): boolean;
  /** Settle what is in the way, asking if need be. False stays. */
  release(move: LeavingMove): Promise<boolean>;
}

let held: LeavingHold | null = null;

/** Stand in the way until the answer is called. */
export function holdLeaving(hold: LeavingHold): () => void {
  held = hold;
  return () => {
    if (held === hold) held = null;
  };
}

export function leavingHold(): LeavingHold | null {
  return held;
}

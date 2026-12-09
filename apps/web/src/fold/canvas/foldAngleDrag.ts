/**
 * The Fold angle row's value while it is dragged
 * (`implementation-plans/fold-3d-folds.md`, "Setting the angle", Live
 * preview): what the folded pane re-poses the last answer to, frame by frame,
 * before the row is let go and the engine is asked. View state, outside React
 * and outside the tools' state — a drag asks the engine nothing, so it must
 * not change what the tools have asked for — published at most once an
 * animation frame; null while nothing is dragged.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

const store = createStore<{ value: number | null }>(() => ({ value: null }));
let frame: number | null = null;
let latest: number | null = null;

const nextFrame = (run: () => void): number | null => {
  if (typeof requestAnimationFrame !== 'function') {
    run();
    return null;
  }
  return requestAnimationFrame(run);
};

/** The row is dragged to `value`, or let go (null): let go at once, a move at the next frame. */
export function setFoldAngleDrag(value: number | null): void {
  latest = value;
  if (value === null) {
    if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    frame = null;
    if (store.getState().value !== null) store.setState({ value: null });
    return;
  }
  if (frame !== null) return;
  frame = nextFrame(() => {
    frame = null;
    if (store.getState().value !== latest) store.setState({ value: latest });
  });
}

/** The value the row is dragged to; null while it is not. */
export function foldAngleDrag(): number | null {
  return store.getState().value;
}

export function useFoldAngleDrag(): number | null {
  return useStore(store, (state) => state.value);
}

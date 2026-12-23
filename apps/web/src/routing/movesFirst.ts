/**
 * A place to hear the browser's Back and Forward ahead of the router. A
 * window's listeners run in the order they were added, capture or not, so it is
 * taken before the router is made.
 */
type MoveListener = (event: PopStateEvent) => void;

let first: MoveListener | null = null;
const hear = (event: PopStateEvent) => first?.(event);

/** Call before the router is made. */
export function listenBeforeRouter(): void {
  window.addEventListener('popstate', hear);
}

/** `listener` hears each move before the router, and can keep it from the router, until the answer is called. */
export function hearMovesFirst(listener: MoveListener): () => void {
  first = listener;
  return () => {
    if (first === listener) first = null;
  };
}

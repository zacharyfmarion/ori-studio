/**
 * The marks a box being dragged on the canvas leaves selected if it is let go
 * now, by id (`implementation-plans/diagram-annotate-multi-select.md`, D1);
 * null with no box in hand. The canvas open in Annotate writes it, and the
 * Layers pane shows those marks selected as the canvas does, each as it is
 * reached. The store hears of them once, as the box lands: so Escape has
 * nothing to take back, and Layers comes forward for what was chosen, not for
 * what a box passed over.
 */
import { useSyncExternalStore } from 'react';
import { sameIds } from '../../lib/listSelection';
import { ZOOM_FRAME_ID } from '../zoom/zoomModel';

let boxed: readonly string[] | null = null;
const listeners = new Set<() => void>();

export function setBoxedMarks(next: readonly string[] | null): void {
  if (boxed === next || (boxed && next && sameIds(boxed, next))) return;
  boxed = next;
  for (const listener of listeners) listener();
}

export function boxedMarks(): readonly string[] | null {
  return boxed;
}

/**
 * What a box over the marks `touched` leaves selected: those alone, or, where
 * it `adds` to them, with those `selected` already — the same list where it
 * touches none. An enlarged step's frame is never one of several, so it is
 * let go for them.
 */
export function boxLeaves(
  selected: readonly string[],
  touched: readonly string[],
  adds: boolean
): readonly string[] {
  if (!adds) return touched;
  if (touched.length === 0) return selected;
  const added = new Set(touched);
  return [...selected.filter((id) => id !== ZOOM_FRAME_ID && !added.has(id)), ...touched];
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What a box in hand leaves selected, for a surface that shows the selected marks. */
export function useBoxedMarks(): readonly string[] | null {
  return useSyncExternalStore(subscribe, boxedMarks, boxedMarks);
}

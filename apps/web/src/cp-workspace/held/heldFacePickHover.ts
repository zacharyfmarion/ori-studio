/**
 * The face under the pointer while Edit's Hold still pick is armed
 * (`heldFacePick.ts`): what the canvas rings and lights, and what makes its
 * cursor a pointer. Outside React and the store, and published only when it
 * changes, so the canvas can ask on every pointer move and only the marks and
 * the cursor render again, and only when the face changes.
 *
 * A module of its own, with no store in it, so the store's pick actions can
 * clear it as they turn the pick off.
 */

/** The face the pointer is over: its figure, and the face from 0, in the kernel's order. */
export interface HeldFacePickHover {
  readonly figureId: string;
  readonly face: number;
}

let hover: HeldFacePickHover | null = null;
const listeners = new Set<() => void>();

/** The face under the pointer, or null; for `useSyncExternalStore`. */
export function heldFacePickHover(): HeldFacePickHover | null {
  return hover;
}

/** Be told when the face under the pointer changes; returns the unsubscribe. */
export function subscribeHeldFacePickHover(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Say which face is under the pointer; nothing is told when it is the one already said. */
export function setHeldFacePickHover(next: HeldFacePickHover | null): void {
  if (
    hover === next ||
    (hover && next && hover.figureId === next.figureId && hover.face === next.face)
  )
    return;
  hover = next;
  for (const listener of listeners) listener();
}
